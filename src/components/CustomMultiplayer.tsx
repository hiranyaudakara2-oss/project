import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  Clock,
  Copy,
  Crown,
  Link2,
  LogOut,
  Play,
  Plus,
  Share2,
  Users,
  Wifi,
  XCircle,
} from 'lucide-react';
import {
  collection,
  deleteDoc,
  doc,
  getDocs,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { useAuth } from '../context/AuthContext';
import { auth, db } from '../lib/firebase';
import { arenaAudio } from '../lib/audio';
import { computeLevelState, generateRoomCode } from '../lib/progression';
import type { CustomRoom, Difficulty, Question, Subject, UserPublic } from '../types/arena';

interface RoomPlayerDoc {
  uid: string;
  displayName: string;
  playerId: string;
  avatarUrl: string;
  isReady: boolean;
  score: number;
  correctCount: number;
  connected: boolean;
  lastAnsweredIndex?: number;
  lastSelectedIndex?: number;
}

interface CustomMultiplayerProps {
  profile: UserPublic;
  subjects: Subject[];
  allQuestions: Question[];
  initialJoinCode?: string;
  onConsumeInitialJoinCode?: () => void;
  onBack: () => void;
}

export function CustomMultiplayer({
  profile,
  subjects,
  allQuestions,
  initialJoinCode,
  onConsumeInitialJoinCode,
  onBack,
}: CustomMultiplayerProps) {
  const { loginWithGoogle, updateLocalProfile } = useAuth();
  const [openRooms, setOpenRooms] = useState<CustomRoom[]>([]);
  const [joinCode, setJoinCode] = useState(initialJoinCode || '');
  const [selectedSubjectId, setSelectedSubjectId] = useState(subjects[0]?.id || 'all');
  const [difficulty, setDifficulty] = useState<Difficulty>('medium');
  const [questionCount, setQuestionCount] = useState(5);
  const [timePerQuestion, setTimePerQuestion] = useState(15);
  const [maxPlayers, setMaxPlayers] = useState(2);

  const [activeRoomId, setActiveRoomId] = useState<string | null>(null);
  const [activeRoom, setActiveRoom] = useState<CustomRoom | null>(null);
  const [players, setPlayers] = useState<RoomPlayerDoc[]>([]);
  const [roomQuestions, setRoomQuestions] = useState<Question[]>([]);
  const [secondsLeft, setSecondsLeft] = useState(0);
  const [selectedOption, setSelectedOption] = useState<number | null>(null);
  const [busyAction, setBusyAction] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [copiedLabel, setCopiedLabel] = useState<'code' | 'link' | 'msg' | null>(null);

  const persistedFinishRef = useRef(false);
  const autoJoinedRef = useRef(false);
  const advancingRef = useRef(false);

  // Listen to open waiting rooms in Firestore for quick join
  useEffect(() => {
    const q = query(
      collection(db, 'customRooms'),
      where('status', '==', 'waiting'),
      limit(15)
    );
    const unsub = onSnapshot(
      q,
      (snap) => {
        setOpenRooms(
          snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<CustomRoom, 'id'>) }))
        );
      },
      () => {}
    );
    return unsub;
  }, []);

  // Real-time listener on active room & its players subcollection
  useEffect(() => {
    if (!activeRoomId) {
      setActiveRoom(null);
      setPlayers([]);
      return;
    }

    const roomRef = doc(db, 'customRooms', activeRoomId);
    const unsubRoom = onSnapshot(
      roomRef,
      (snap) => {
        if (!snap.exists()) {
          setActiveRoom(null);
          setActiveRoomId(null);
          setErrorMsg('Room was closed by the host.');
          return;
        }
        const data = { id: snap.id, ...(snap.data() as Omit<CustomRoom, 'id'>) };
        setActiveRoom(data);
      },
      (err) => {
        setErrorMsg(err.message || 'Failed to sync room state.');
      }
    );

    const playersRef = collection(db, 'customRooms', activeRoomId, 'players');
    const unsubPlayers = onSnapshot(
      playersRef,
      (snap) => {
        setPlayers(snap.docs.map((d) => d.data() as RoomPlayerDoc));
      },
      () => {}
    );

    return () => {
      unsubRoom();
      unsubPlayers();
    };
  }, [activeRoomId]);

  // Resolve ordered room questions whenever activeRoom.questionIds changes
  useEffect(() => {
    if (!activeRoom || !activeRoom.questionIds?.length) {
      setRoomQuestions([]);
      return;
    }

    const byId = new Map(allQuestions.map((q) => [q.id, q]));
    const resolved = activeRoom.questionIds
      .map((id) => byId.get(id))
      .filter((q): q is Question => Boolean(q));

    if (resolved.length === activeRoom.questionIds.length) {
      setRoomQuestions(resolved);
      return;
    }

    // Fallback fetch in case local question snapshot hasn't loaded every question
    void getDocs(query(collection(db, 'questions'), where('status', '==', 'published'), limit(200)))
      .then((snap) => {
        const fetched = new Map(
          snap.docs.map((d) => [d.id, { id: d.id, ...(d.data() as Omit<Question, 'id'>) }])
        );
        const list = activeRoom.questionIds
          .map((id) => fetched.get(id))
          .filter((q): q is Question => Boolean(q));
        setRoomQuestions(list);
      })
      .catch(() => {});
  }, [activeRoom, allQuestions]);

  // Reset local selection when question index advances
  const currentQIdx = activeRoom?.currentQuestionIndex ?? 0;
  useEffect(() => {
    advancingRef.current = false;
    const me = players.find((p) => p.uid === profile.uid);
    if (me && me.lastAnsweredIndex === currentQIdx && typeof me.lastSelectedIndex === 'number') {
      setSelectedOption(me.lastSelectedIndex);
    } else {
      setSelectedOption(null);
    }
  }, [currentQIdx, activeRoom?.id, players, profile.uid]);

  // Synchronized countdown timer driven by Firestore questionStartedAt
  useEffect(() => {
    if (!activeRoom || activeRoom.status !== 'in_progress') {
      setSecondsLeft(0);
      return;
    }
    const updateTimer = () => {
      const startedAt = activeRoom.questionStartedAt || Date.now();
      const deadline = startedAt + activeRoom.timePerQuestion * 1000;
      const remaining = Math.max(0, Math.ceil((deadline - Date.now()) / 1000));
      setSecondsLeft(remaining);
    };
    updateTimer();
    const interval = window.setInterval(updateTimer, 250);
    return () => window.clearInterval(interval);
  }, [activeRoom]);

  const persistPlayerOutcome = useCallback(
    async (room: CustomRoom, sortedResults: RoomPlayerDoc[]) => {
      if (persistedFinishRef.current) return;
      persistedFinishRef.current = true;

      const myResult = sortedResults.find((r) => r.uid === profile.uid);
      if (!myResult) return;

      const winner = sortedResults[0] || null;
      const isWinner = winner?.uid === profile.uid;
      const xpEarned = Math.min(400, 30 + myResult.correctCount * 18 + (isWinner ? 60 : 0));
      const nextXp = profile.xp + xpEarned;
      const levelInfo = computeLevelState(nextXp);
      const nextGames = profile.gamesPlayed + 1;
      const nextWins = profile.gamesWon + (isWinner ? 1 : 0);
      const nextCustomWins = profile.customWins + (isWinner ? 1 : 0);
      const nextCorrect = profile.correctAnswers + myResult.correctCount;
      const nextTotalQ = profile.totalQuestionsAnswered + room.questionCount;
      const nextAcc = nextTotalQ > 0 ? Math.round((nextCorrect / nextTotalQ) * 100) : 0;

      updateLocalProfile({
        ...profile,
        xp: nextXp,
        level: levelInfo.level,
        gamesPlayed: nextGames,
        gamesWon: nextWins,
        customWins: nextCustomWins,
        correctAnswers: nextCorrect,
        totalQuestionsAnswered: nextTotalQ,
        accuracy: nextAcc,
      });

      if (!auth.currentUser) return;

      const batch = writeBatch(db);
      batch.update(doc(db, 'users', profile.uid), {
        xp: nextXp,
        level: levelInfo.level,
        gamesPlayed: nextGames,
        gamesWon: nextWins,
        customWins: nextCustomWins,
        correctAnswers: nextCorrect,
        totalQuestionsAnswered: nextTotalQ,
        accuracy: nextAcc,
        updatedAt: serverTimestamp(),
      });

      batch.set(doc(db, 'leaderboard', profile.uid), {
        uid: profile.uid,
        playerId: profile.playerId,
        displayName: profile.displayName,
        avatarUrl: profile.avatarUrl,
        level: levelInfo.level,
        xp: nextXp,
        rankPoints: profile.rankPoints,
        weeklyRankPoints: profile.weeklyRankPoints,
        monthlyRankPoints: profile.monthlyRankPoints,
        accuracy: nextAcc,
        customWins: nextCustomWins,
        eventWins: profile.eventWins,
        gamesPlayed: nextGames,
        updatedAt: serverTimestamp(),
      });

      if (room.hostUid === profile.uid) {
        batch.set(doc(db, 'customMatches', `${room.id}_${Date.now()}`), {
          roomId: room.id,
          roomCode: room.roomCode,
          hostUid: room.hostUid,
          participantUids: sortedResults.map((r) => r.uid).slice(0, 12),
          winnerUid: winner?.uid || profile.uid,
          winnerName: winner?.displayName || profile.displayName,
          subjectName: room.subjectName,
          results: sortedResults.slice(0, 12).map((r) => ({
            uid: r.uid,
            displayName: r.displayName,
            playerId: r.playerId,
            avatarUrl: r.avatarUrl,
            score: r.score,
            correctCount: r.correctCount,
          })),
          createdAt: serverTimestamp(),
        });
      }

      await batch.commit().catch(() => {});
    },
    [profile, updateLocalProfile]
  );

  // Trigger final outcome persistence + victory chime when room reaches 'finished'
  const sortedPlayers = useMemo(
    () =>
      [...players].sort(
        (a, b) => b.score - a.score || b.correctCount - a.correctCount
      ),
    [players]
  );

  useEffect(() => {
    if (activeRoom?.status === 'finished' && sortedPlayers.length > 0 && !persistedFinishRef.current) {
      arenaAudio.playVictory();
      void persistPlayerOutcome(activeRoom, sortedPlayers);
    }
  }, [activeRoom, sortedPlayers, persistPlayerOutcome]);

  // Host orchestrates synced reveal & question progression in Firestore
  useEffect(() => {
    if (!activeRoom || activeRoom.status !== 'in_progress') return;
    if (activeRoom.hostUid !== profile.uid) return;
    if (roomQuestions.length === 0) return;

    const qIdx = activeRoom.currentQuestionIndex ?? 0;
    const connectedPlayers = players.filter((p) => p.connected);
    const allAnswered =
      connectedPlayers.length > 0 &&
      connectedPlayers.every((p) => p.lastAnsweredIndex === qIdx);

    if (!activeRoom.revealAnswer && (allAnswered || secondsLeft <= 0)) {
      void updateDoc(doc(db, 'customRooms', activeRoom.id), {
        revealAnswer: true,
        updatedAt: serverTimestamp(),
      }).catch(() => {});
      return;
    }

    if (activeRoom.revealAnswer && !advancingRef.current) {
      advancingRef.current = true;
      const timer = window.setTimeout(() => {
        const nextIdx = qIdx + 1;
        if (nextIdx >= roomQuestions.length) {
          void updateDoc(doc(db, 'customRooms', activeRoom.id), {
            status: 'finished',
            revealAnswer: false,
            updatedAt: serverTimestamp(),
          }).catch(() => {
            advancingRef.current = false;
          });
        } else {
          void updateDoc(doc(db, 'customRooms', activeRoom.id), {
            currentQuestionIndex: nextIdx,
            questionStartedAt: Date.now(),
            revealAnswer: false,
            updatedAt: serverTimestamp(),
          }).catch(() => {
            advancingRef.current = false;
          });
        }
      }, 2200);
      return () => window.clearTimeout(timer);
    }
  }, [activeRoom, players, roomQuestions.length, secondsLeft, profile.uid]);

  const handleCreateRoom = async () => {
    setErrorMsg(null);
    arenaAudio.playClick();
    if (!auth.currentUser) {
      setErrorMsg('Please connect a Google account or enable Firebase Anonymous Auth to host live multiplayer rooms.');
      return;
    }

    persistedFinishRef.current = false;
    let pool = allQuestions.filter((q) => q.status === 'published');
    if (selectedSubjectId !== 'all') {
      const bySubj = pool.filter((q) => q.subjectId === selectedSubjectId);
      if (bySubj.length > 0) pool = bySubj;
    }
    const byDiff = pool.filter((q) => q.difficulty === difficulty);
    if (byDiff.length >= Math.min(3, questionCount)) pool = byDiff;

    if (pool.length < 3) {
      setErrorMsg('At least 3 published questions are required to create a Custom Room.');
      return;
    }

    const shuffled = [...pool].sort(() => Math.random() - 0.5).slice(0, questionCount);
    const roomCode = generateRoomCode();
    const roomId = `room_${roomCode}_${Date.now()}`;
    const subjName =
      selectedSubjectId === 'all'
        ? 'Mixed Tech'
        : subjects.find((s) => s.id === selectedSubjectId)?.name || 'Tech Quiz';

    setBusyAction(true);
    try {
      await setDoc(doc(db, 'customRooms', roomId), {
        roomCode,
        hostUid: profile.uid,
        hostName: profile.displayName,
        subjectId: selectedSubjectId,
        subjectName: subjName,
        difficulty,
        questionCount: shuffled.length,
        timePerQuestion,
        maxPlayers,
        playerCount: 1,
        status: 'waiting',
        questionIds: shuffled.map((q) => q.id),
        currentQuestionIndex: 0,
        questionStartedAt: 0,
        revealAnswer: false,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      await setDoc(doc(db, 'customRooms', roomId, 'players', profile.uid), {
        uid: profile.uid,
        displayName: profile.displayName,
        playerId: profile.playerId,
        avatarUrl: profile.avatarUrl,
        isReady: true,
        score: 0,
        correctCount: 0,
        connected: true,
        lastAnsweredIndex: -1,
        lastSelectedIndex: -1,
        joinedAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      setActiveRoomId(roomId);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to create room.');
    } finally {
      setBusyAction(false);
    }
  };

  const handleJoinRoom = useCallback(
    async (codeRaw: string) => {
      setErrorMsg(null);
      arenaAudio.playClick();
      if (!auth.currentUser) {
        setErrorMsg('Please connect a Google account to join live multiplayer rooms.');
        return;
      }

      persistedFinishRef.current = false;
      const code = codeRaw.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);
      if (code.length !== 6) {
        setErrorMsg('Enter a valid 6-character Room Code.');
        return;
      }

      setBusyAction(true);
      try {
        const snap = await getDocs(
          query(
            collection(db, 'customRooms'),
            where('roomCode', '==', code),
            limit(5)
          )
        );
        const rDoc = snap.docs.find((d) => (d.data() as CustomRoom).status === 'waiting');
        if (!rDoc) {
          setErrorMsg('Room not found or match has already started.');
          return;
        }

        const rData = rDoc.data() as CustomRoom;
        const playersSnap = await getDocs(collection(db, 'customRooms', rDoc.id, 'players'));
        const alreadyIn = playersSnap.docs.some((d) => d.id === profile.uid);

        if (!alreadyIn && playersSnap.size >= rData.maxPlayers) {
          setErrorMsg('This room is already full.');
          return;
        }

        await setDoc(doc(db, 'customRooms', rDoc.id, 'players', profile.uid), {
          uid: profile.uid,
          displayName: profile.displayName,
          playerId: profile.playerId,
          avatarUrl: profile.avatarUrl,
          isReady: false,
          score: 0,
          correctCount: 0,
          connected: true,
          lastAnsweredIndex: -1,
          lastSelectedIndex: -1,
          joinedAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });

        if (!alreadyIn) {
          await updateDoc(doc(db, 'customRooms', rDoc.id), {
            playerCount: Math.min(rData.maxPlayers, playersSnap.size + 1),
            updatedAt: serverTimestamp(),
          }).catch(() => {});
        }

        setActiveRoomId(rDoc.id);
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : 'Failed to join room.');
      } finally {
        setBusyAction(false);
      }
    },
    [profile.uid, profile.displayName, profile.playerId, profile.avatarUrl]
  );

  // Auto-join from shareable ?room=XXXXXX invite URL
  useEffect(() => {
    if (!initialJoinCode || autoJoinedRef.current) return;
    autoJoinedRef.current = true;
    setJoinCode(initialJoinCode);
    onConsumeInitialJoinCode?.();
    if (auth.currentUser) {
      void handleJoinRoom(initialJoinCode);
    }
  }, [initialJoinCode, onConsumeInitialJoinCode, handleJoinRoom]);

  const handleToggleReady = async () => {
    if (!activeRoom) return;
    const me = players.find((p) => p.uid === profile.uid);
    if (!me) return;
    arenaAudio.playClick();
    await updateDoc(doc(db, 'customRooms', activeRoom.id, 'players', profile.uid), {
      isReady: !me.isReady,
      updatedAt: serverTimestamp(),
    }).catch(() => {});
  };

  const handleStartMatch = async () => {
    if (!activeRoom || activeRoom.hostUid !== profile.uid) return;
    arenaAudio.playClick();
    setErrorMsg(null);
    try {
      await updateDoc(doc(db, 'customRooms', activeRoom.id), {
        status: 'in_progress',
        currentQuestionIndex: 0,
        questionStartedAt: Date.now(),
        revealAnswer: false,
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to start match.');
    }
  };

  const handleSubmitAnswer = async (idx: number) => {
    if (!activeRoom || activeRoom.status !== 'in_progress' || activeRoom.revealAnswer) return;
    const qIdx = activeRoom.currentQuestionIndex ?? 0;
    const q = roomQuestions[qIdx];
    const me = players.find((p) => p.uid === profile.uid);
    if (!q || !me || me.lastAnsweredIndex === qIdx || selectedOption !== null) return;

    setSelectedOption(idx);
    const isCorrect = idx === q.correctIndex;
    if (isCorrect) {
      arenaAudio.playCorrect();
    } else {
      arenaAudio.playWrong();
    }

    const pointsEarned = isCorrect ? Math.round(100 + secondsLeft * 5) : 0;
    await updateDoc(doc(db, 'customRooms', activeRoom.id, 'players', profile.uid), {
      score: me.score + pointsEarned,
      correctCount: me.correctCount + (isCorrect ? 1 : 0),
      lastAnsweredIndex: qIdx,
      lastSelectedIndex: idx,
      updatedAt: serverTimestamp(),
    }).catch(() => {});
  };

  const handleLeaveRoom = async () => {
    if (!activeRoom) {
      setActiveRoomId(null);
      return;
    }
    arenaAudio.playClick();
    const roomId = activeRoom.id;
    const isHost = activeRoom.hostUid === profile.uid;
    const isWaiting = activeRoom.status === 'waiting';

    setActiveRoomId(null);
    setActiveRoom(null);
    setPlayers([]);

    if (auth.currentUser) {
      if (isHost && isWaiting) {
        await deleteDoc(doc(db, 'customRooms', roomId)).catch(() => {});
      } else {
        await deleteDoc(doc(db, 'customRooms', roomId, 'players', profile.uid)).catch(() => {});
        if (isWaiting) {
          await updateDoc(doc(db, 'customRooms', roomId), {
            playerCount: Math.max(0, players.length - 1),
            updatedAt: serverTimestamp(),
          }).catch(() => {});
        }
      }
    }
  };

  const handleCopy = async (text: string, type: 'code' | 'link' | 'msg') => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedLabel(type);
      window.setTimeout(() => setCopiedLabel(null), 1800);
    } catch {
      // ignore clipboard restrictions
    }
  };

  // --- 1. Render Final Results Podium ---
  if (activeRoom && activeRoom.status === 'finished') {
    const winner = sortedPlayers[0] || null;
    return (
      <div className="max-w-2xl mx-auto space-y-5">
        <div className="glass-panel-accent rounded-3xl p-6 sm:p-8 text-center space-y-5">
          <div className="mx-auto w-14 h-14 rounded-2xl bg-amber-500/15 border border-amber-400/40 flex items-center justify-center text-amber-400">
            <Crown className="w-7 h-7" />
          </div>
          <div>
            <div className="text-xs text-slate-400 uppercase tracking-wider">
              Room {activeRoom.roomCode} · {activeRoom.subjectName}
            </div>
            <h2 className="font-display text-2xl sm:text-3xl font-extrabold text-white mt-1">
              {winner ? `${winner.displayName} Wins!` : 'Match Finished'}
            </h2>
          </div>

          <div className="space-y-2.5 text-left">
            {sortedPlayers.map((r, idx) => (
              <div
                key={r.uid}
                className={`flex items-center justify-between rounded-2xl border p-3.5 ${
                  idx === 0
                    ? 'bg-amber-500/12 border-amber-400/45'
                    : 'glass-inset'
                }`}
              >
                <div className="flex items-center gap-3 min-w-0">
                  <span className="font-mono-num text-sm font-bold text-slate-300 w-6">
                    #{idx + 1}
                  </span>
                  <img
                    src={r.avatarUrl}
                    alt={r.displayName}
                    referrerPolicy="no-referrer"
                    className="w-9 h-9 rounded-lg object-cover border border-white/10"
                  />
                  <div className="min-w-0">
                    <div className="text-sm font-semibold text-white truncate">
                      {r.displayName} {r.uid === profile.uid ? '(You)' : ''}
                    </div>
                    <div className="text-xs text-slate-400 font-mono-num">
                      {r.correctCount}/{activeRoom.questionCount} correct
                    </div>
                  </div>
                </div>
                <div className="font-mono-num text-base font-bold text-cyan-300">
                  {r.score} pts
                </div>
              </div>
            ))}
          </div>

          <button
            type="button"
            onClick={() => void handleLeaveRoom()}
            className="w-full min-h-[48px] rounded-xl btn-arena-primary text-sm font-semibold text-white cursor-pointer"
          >
            Back to Custom Lobby
          </button>
        </div>
      </div>
    );
  }

  // --- 2. Render Active In-Progress Match ---
  if (activeRoom && activeRoom.status === 'in_progress') {
    const qIdx = activeRoom.currentQuestionIndex ?? 0;
    const q = roomQuestions[qIdx];
    const me = players.find((p) => p.uid === profile.uid);
    const hasAnswered = me?.lastAnsweredIndex === qIdx || selectedOption !== null;
    const isReveal = Boolean(activeRoom.revealAnswer);

    if (!q) {
      return (
        <div className="max-w-xl mx-auto glass-panel-accent rounded-3xl p-8 text-center space-y-3">
          <div className="mx-auto w-8 h-8 rounded-full border-2 border-cyan-400 border-t-transparent animate-spin" />
          <p className="text-sm text-slate-300">Syncing room question deck...</p>
        </div>
      );
    }

    return (
      <div className="max-w-4xl mx-auto grid grid-cols-1 lg:grid-cols-12 gap-5">
        <div className="lg:col-span-8 space-y-4">
          <div className="glass-panel-accent rounded-3xl p-4 sm:p-5 flex items-center justify-between">
            <div>
              <div className="text-xs text-slate-400">
                Room {activeRoom.roomCode} · {activeRoom.subjectName}
              </div>
              <div className="font-mono-num text-sm sm:text-base font-bold text-white mt-0.5">
                Question {qIdx + 1} of {roomQuestions.length}
              </div>
            </div>
            <div
              className={`flex items-center gap-2 font-mono-num text-lg font-bold px-3.5 py-1.5 rounded-xl border ${
                secondsLeft <= 5
                  ? 'bg-rose-500/15 border-rose-500/45 text-rose-300'
                  : 'glass-inset border-cyan-400/30 text-cyan-300'
              }`}
            >
              <Clock className="w-4 h-4" />
              <span>{secondsLeft}s</span>
            </div>
          </div>

          <div className="glass-panel-accent rounded-3xl p-5 sm:p-6 space-y-5">
            <h2 className="font-display text-lg sm:text-2xl font-bold text-white leading-snug">
              {q.questionText}
            </h2>

            {q.imageUrl && (
              <img
                src={q.imageUrl}
                alt="Question visual"
                referrerPolicy="no-referrer"
                className="rounded-2xl max-h-52 mx-auto object-contain border border-white/10"
              />
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {q.options.map((opt, idx) => {
                const isCorrect = idx === q.correctIndex;
                const isPicked = selectedOption === idx;
                let cls =
                  'glass-inset hover:border-cyan-400/55 hover:bg-cyan-500/[0.06] text-slate-100';
                if (isReveal) {
                  if (isCorrect) {
                    cls = 'bg-emerald-500/15 border-emerald-400 text-emerald-100';
                  } else if (isPicked) {
                    cls = 'bg-rose-500/15 border-rose-400 text-rose-100';
                  } else {
                    cls = 'glass-inset opacity-45 text-slate-500';
                  }
                } else if (isPicked) {
                  cls = 'bg-cyan-500/20 border-cyan-400 text-cyan-100';
                }

                return (
                  <button
                    key={idx}
                    type="button"
                    disabled={hasAnswered || isReveal}
                    onClick={() => void handleSubmitAnswer(idx)}
                    className={`min-h-[56px] w-full text-left rounded-2xl border px-4 py-3.5 text-sm font-medium flex items-center gap-3 transition-all active:scale-[0.99] cursor-pointer disabled:cursor-default ${cls}`}
                  >
                    <span className="font-mono-num text-xs font-bold w-8 h-8 rounded-xl bg-white/[0.06] border border-white/[0.08] flex items-center justify-center shrink-0">
                      {String.fromCharCode(65 + idx)}
                    </span>
                    <span className="flex-1 leading-snug">{opt}</span>
                    {isReveal && isCorrect && (
                      <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0" />
                    )}
                    {isReveal && isPicked && !isCorrect && (
                      <XCircle className="w-5 h-5 text-rose-400 shrink-0" />
                    )}
                  </button>
                );
              })}
            </div>

            {isReveal && q.explanation && (
              <div className="rounded-2xl bg-cyan-500/10 border border-cyan-400/30 p-3.5 text-xs text-cyan-100 leading-relaxed">
                <strong className="text-cyan-300">Explanation: </strong>
                {q.explanation}
              </div>
            )}
          </div>
        </div>

        {/* Live Head-to-Head Standings */}
        <div className="lg:col-span-4 glass-panel rounded-3xl p-5 space-y-3 h-fit">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span className="font-semibold text-white">Live Standings</span>
            <span className="inline-flex items-center gap-1 text-emerald-400">
              <Wifi className="w-3.5 h-3.5" />
              <span>Cloud Sync</span>
            </span>
          </div>

          <div className="divide-y divide-white/[0.06]">
            {sortedPlayers.map((p) => {
              const answeredThisQ = p.lastAnsweredIndex === qIdx;
              return (
                <div
                  key={p.uid}
                  className="flex items-center justify-between py-2.5 first:pt-0 last:pb-0"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <img
                      src={p.avatarUrl}
                      alt={p.displayName}
                      referrerPolicy="no-referrer"
                      className="w-8 h-8 rounded-lg object-cover border border-white/10"
                    />
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-white truncate">
                        {p.displayName} {p.uid === profile.uid ? '(You)' : ''}
                      </div>
                      <div className="text-[11px] text-slate-400">
                        {answeredThisQ ? 'Locked In' : 'Thinking'}
                      </div>
                    </div>
                  </div>
                  <div className="font-mono-num text-sm font-bold text-cyan-300">
                    {p.score}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    );
  }

  // --- 3. Render Waiting Lobby ---
  if (activeRoom) {
    const isHost = activeRoom.hostUid === profile.uid;
    const me = players.find((p) => p.uid === profile.uid);
    const connectedCount = players.filter((p) => p.connected).length;
    const allGuestsReady = players
      .filter((p) => p.uid !== activeRoom.hostUid && p.connected)
      .every((p) => p.isReady);
    const inviteLink =
      typeof window !== 'undefined'
        ? `${window.location.origin}/?room=${activeRoom.roomCode}`
        : activeRoom.roomCode;

    return (
      <div className="max-w-3xl mx-auto space-y-5">
        <div className="glass-panel-accent rounded-3xl p-5 sm:p-6 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-4 border-b border-white/[0.08] pb-4">
            <div>
              <div className="text-xs text-slate-400">
                {activeRoom.subjectName} · {activeRoom.questionCount} Questions · {activeRoom.timePerQuestion}s/Q
              </div>
              <div className="flex flex-wrap items-center gap-2.5 mt-1">
                <h2 className="font-display text-2xl font-bold text-white">
                  Room <span className="font-mono-num text-cyan-400">{activeRoom.roomCode}</span>
                </h2>
                <button
                  type="button"
                  onClick={() => void handleCopy(activeRoom.roomCode, 'code')}
                  className="inline-flex items-center gap-1.5 rounded-xl glass-inset hover:border-white/20 px-3 py-1.5 text-xs font-medium text-slate-200 cursor-pointer"
                >
                  <Copy className="w-3.5 h-3.5" />
                  {copiedLabel === 'code' ? 'Copied Code' : 'Copy Code'}
                </button>
                <button
                  type="button"
                  onClick={() => void handleCopy(inviteLink, 'link')}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-cyan-500/15 hover:bg-cyan-500/25 border border-cyan-400/30 px-3 py-1.5 text-xs font-medium text-cyan-300 cursor-pointer"
                >
                  <Link2 className="w-3.5 h-3.5" />
                  {copiedLabel === 'link' ? 'Link Copied' : 'Invite Link'}
                </button>
              </div>
            </div>

            <button
              type="button"
              onClick={() => void handleLeaveRoom()}
              className="inline-flex items-center gap-2 rounded-xl glass-inset hover:border-rose-500/50 px-4 py-2 text-xs font-semibold text-slate-300 hover:text-rose-300 min-h-[42px] cursor-pointer"
            >
              <LogOut className="w-4 h-4" />
              Leave Room
            </button>
          </div>

          {errorMsg && (
            <div className="rounded-xl bg-rose-500/10 border border-rose-500/30 px-4 py-3 text-xs text-rose-300">
              {errorMsg}
            </div>
          )}

          {/* Player Roster */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between text-xs text-slate-400">
              <span>
                Players ({players.length}/{activeRoom.maxPlayers})
              </span>
              <span>Real-time Cloud Lobby</span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {players.map((p) => (
                <div
                  key={p.uid}
                  className="flex items-center justify-between rounded-2xl glass-inset p-3.5"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <img
                      src={p.avatarUrl}
                      alt={p.displayName}
                      referrerPolicy="no-referrer"
                      className="w-10 h-10 rounded-xl object-cover border border-white/10"
                    />
                    <div className="min-w-0">
                      <div className="text-sm font-semibold text-white truncate flex items-center gap-1.5">
                        <span>{p.displayName}</span>
                        {p.uid === activeRoom.hostUid && (
                          <Crown className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                        )}
                      </div>
                      <div className="text-xs text-slate-400 font-mono-num">
                        ID {p.playerId}
                      </div>
                    </div>
                  </div>
                  <span
                    className={`text-xs font-semibold ${
                      p.uid === activeRoom.hostUid || p.isReady
                        ? 'text-emerald-400'
                        : 'text-amber-400'
                    }`}
                  >
                    {p.uid === activeRoom.hostUid ? 'Host' : p.isReady ? 'Ready' : 'Not Ready'}
                  </span>
                </div>
              ))}
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-white/[0.08]">
            <button
              type="button"
              onClick={() =>
                void handleCopy(
                  `Join my TECH QUIZ ARENA match (${activeRoom.roomCode}): ${inviteLink}`,
                  'msg'
                )
              }
              className="inline-flex items-center gap-2 rounded-xl glass-inset hover:border-white/20 px-4 py-2.5 text-xs font-semibold text-slate-200 min-h-[44px] cursor-pointer"
            >
              <Share2 className="w-4 h-4" />
              {copiedLabel === 'msg' ? 'Invite Copied!' : 'Share Invite Message'}
            </button>

            {isHost ? (
              <button
                type="button"
                disabled={connectedCount < 2 || !allGuestsReady}
                onClick={() => void handleStartMatch()}
                className="inline-flex items-center gap-2 rounded-xl btn-arena-primary disabled:opacity-50 px-6 py-2.5 text-sm font-semibold text-white min-h-[46px] cursor-pointer"
              >
                <Play className="w-4 h-4" />
                {connectedCount < 2
                  ? 'Waiting for Opponent (1/2)'
                  : !allGuestsReady
                    ? 'Waiting for Ready'
                    : 'Start Match'}
              </button>
            ) : (
              <button
                type="button"
                onClick={() => void handleToggleReady()}
                className={`inline-flex items-center gap-2 rounded-xl px-6 py-2.5 text-sm font-semibold min-h-[46px] cursor-pointer ${
                  me?.isReady
                    ? 'bg-emerald-600 hover:bg-emerald-500 text-white'
                    : 'btn-arena-primary text-white'
                }`}
              >
                <CheckCircle2 className="w-4 h-4" />
                {me?.isReady ? 'Ready (Click to Cancel)' : 'Mark as Ready'}
              </button>
            )}
          </div>
        </div>
      </div>
    );
  }

  // --- 4. Render Create / Join Custom Room Hub ---
  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between gap-4">
        <div>
          <h2 className="font-display text-2xl sm:text-3xl font-extrabold text-white tracking-tight">
            Custom 1v1 &amp; Private Rooms
          </h2>
          <p className="text-sm text-slate-400">
            Generate a 6-digit invite code &amp; link to duel friends in real time.
          </p>
        </div>
        <button
          type="button"
          onClick={onBack}
          className="rounded-xl glass-panel hover:border-white/20 px-4 py-2 text-xs font-semibold text-slate-300 hover:text-white min-h-[42px] cursor-pointer"
        >
          Back
        </button>
      </div>

      {!auth.currentUser && (
        <div className="glass-panel-accent rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3">
          <div className="text-xs text-cyan-100">
            Connect a Google account (or enable Anonymous Auth in Firebase) to host and join cross-device multiplayer rooms.
          </div>
          <button
            type="button"
            onClick={() => void loginWithGoogle()}
            className="rounded-xl bg-white hover:bg-slate-100 text-slate-900 px-4 py-2 text-xs font-semibold min-h-[40px] cursor-pointer"
          >
            Sign In with Google
          </button>
        </div>
      )}

      {errorMsg && (
        <div className="rounded-xl bg-rose-500/10 border border-rose-500/30 px-4 py-3 text-xs text-rose-300">
          {errorMsg}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Create Room Panel */}
        <div className="lg:col-span-7 glass-panel-accent rounded-3xl p-5 sm:p-6 space-y-5">
          <h3 className="font-display text-lg font-bold text-white flex items-center gap-2">
            <Plus className="w-4 h-4 text-cyan-400" />
            Create Private Room
          </h3>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div>
              <label className="block text-xs text-slate-400 mb-1.5">Subject</label>
              <select
                value={selectedSubjectId}
                onChange={(e) => setSelectedSubjectId(e.target.value)}
                className="w-full rounded-xl glass-inset px-3.5 py-2.5 text-sm text-white min-h-[46px]"
              >
                <option value="all">Mixed Tech Subjects</option>
                {subjects.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs text-slate-400 mb-1.5">Difficulty</label>
              <select
                value={difficulty}
                onChange={(e) => setDifficulty(e.target.value as Difficulty)}
                className="w-full rounded-xl glass-inset px-3.5 py-2.5 text-sm text-white min-h-[46px]"
              >
                <option value="easy">Easy</option>
                <option value="medium">Medium</option>
                <option value="hard">Hard</option>
              </select>
            </div>

            <div>
              <label className="block text-xs text-slate-400 mb-1.5">Questions</label>
              <select
                value={questionCount}
                onChange={(e) => setQuestionCount(Number(e.target.value))}
                className="w-full rounded-xl glass-inset px-3.5 py-2.5 text-sm text-white min-h-[46px]"
              >
                <option value={5}>5 Questions</option>
                <option value={10}>10 Questions</option>
                <option value={15}>15 Questions</option>
              </select>
            </div>

            <div>
              <label className="block text-xs text-slate-400 mb-1.5">Timer per Question</label>
              <select
                value={timePerQuestion}
                onChange={(e) => setTimePerQuestion(Number(e.target.value))}
                className="w-full rounded-xl glass-inset px-3.5 py-2.5 text-sm text-white min-h-[46px]"
              >
                <option value={10}>10 Seconds</option>
                <option value={15}>15 Seconds</option>
                <option value={20}>20 Seconds</option>
                <option value={30}>30 Seconds</option>
              </select>
            </div>

            <div className="sm:col-span-2">
              <label className="block text-xs text-slate-400 mb-1.5">Max Players</label>
              <select
                value={maxPlayers}
                onChange={(e) => setMaxPlayers(Number(e.target.value))}
                className="w-full rounded-xl glass-inset px-3.5 py-2.5 text-sm text-white min-h-[46px]"
              >
                <option value={2}>2 Players (1v1 Duel)</option>
                <option value={4}>4 Players</option>
                <option value={6}>6 Players</option>
                <option value={8}>8 Players</option>
              </select>
            </div>
          </div>

          <button
            type="button"
            disabled={busyAction}
            onClick={() => void handleCreateRoom()}
            className="w-full min-h-[50px] rounded-xl btn-arena-primary disabled:opacity-60 text-sm font-semibold text-white cursor-pointer"
          >
            {busyAction ? 'Creating Room...' : 'Create Room & Get 6-Digit Code'}
          </button>
        </div>

        {/* Join by Code + Open Rooms */}
        <div className="lg:col-span-5 space-y-5">
          <div className="glass-panel-accent rounded-3xl p-5 sm:p-6 space-y-3">
            <h3 className="font-display text-lg font-bold text-white">Join Room by Code</h3>
            <div className="flex gap-2">
              <input
                type="text"
                maxLength={6}
                value={joinCode}
                onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
                placeholder="ABC123"
                className="flex-1 rounded-xl glass-inset px-4 py-2.5 font-mono-num text-sm uppercase tracking-widest text-white min-h-[46px]"
              />
              <button
                type="button"
                disabled={busyAction}
                onClick={() => void handleJoinRoom(joinCode)}
                className="rounded-xl bg-cyan-400 hover:bg-cyan-300 px-5 text-sm font-semibold text-slate-950 min-h-[46px] cursor-pointer disabled:opacity-60 transition-colors"
              >
                Join
              </button>
            </div>
          </div>

          <div className="glass-panel rounded-3xl p-5 sm:p-6 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-base font-bold text-white flex items-center gap-2">
                <Users className="w-4 h-4 text-cyan-400" />
                Open Waiting Rooms
              </h3>
              <span className="font-mono-num text-xs text-slate-400">
                {openRooms.length}
              </span>
            </div>
            {openRooms.length === 0 ? (
              <p className="text-xs text-slate-400">
                No public waiting rooms yet. Create one and share the 6-character code or invite link.
              </p>
            ) : (
              <div className="divide-y divide-white/[0.06] max-h-60 overflow-y-auto">
                {openRooms.map((r) => (
                  <div
                    key={r.id}
                    className="flex items-center justify-between py-3 first:pt-0 last:pb-0 gap-3"
                  >
                    <div className="min-w-0">
                      <div className="text-sm font-semibold text-white truncate">
                        {r.hostName}&apos;s Room ({r.roomCode})
                      </div>
                      <div className="text-xs text-slate-400">
                        {r.subjectName} · {r.questionCount}Q · {r.playerCount}/{r.maxPlayers}
                      </div>
                    </div>
                    <button
                      type="button"
                      disabled={busyAction}
                      onClick={() => void handleJoinRoom(r.roomCode)}
                      className="rounded-xl glass-inset hover:border-cyan-400/40 px-3.5 py-2 text-xs font-semibold text-cyan-300 shrink-0 cursor-pointer"
                    >
                      Join
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
