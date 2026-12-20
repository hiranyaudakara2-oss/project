import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { FirebaseError } from 'firebase/app';
import { signInAnonymously } from 'firebase/auth';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Copy,
  Crown,
  Flame,
  Link2,
  LogOut,
  Play,
  Plus,
  Share2,
  Users,
  Wifi,
  X,
  XCircle,
} from 'lucide-react';
import {
  arrayRemove,
  arrayUnion,
  collection,
  deleteDoc,
  deleteField,
  doc,
  getDoc,
  limit,
  onSnapshot,
  query,
  runTransaction,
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
import type {
  CustomRoom,
  Difficulty,
  Question,
  RoomPlayer,
  RoomQuestion,
  Subject,
  UserPublic,
} from '../types/arena';

class RoomActionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'RoomActionError';
  }
}

interface ToastState {
  type: 'error' | 'success' | 'info';
  message: string;
}

interface CustomMultiplayerProps {
  profile: UserPublic;
  subjects: Subject[];
  allQuestions: Question[];
  initialJoinCode?: string;
  onConsumeInitialJoinCode?: () => void;
  onBack: () => void;
}

const ROOM_CODE_PATTERN = /^[A-Z0-9]{6}$/;

function toRoomQuestions(pool: Question[]): RoomQuestion[] {
  return pool.map((q) => ({
    id: q.id,
    subjectName: q.subjectName,
    difficulty: q.difficulty,
    questionText: q.questionText,
    imageUrl: q.imageUrl || '',
    options: q.options,
    correctIndex: q.correctIndex,
    explanation: q.explanation || '',
    timeLimitSec: q.timeLimitSec,
    xpValue: q.xpValue,
  }));
}

function formatRoomFirebaseError(err: unknown, fallback: string): string {
  if (err instanceof RoomActionError) {
    return err.message;
  }
  if (err instanceof FirebaseError || (typeof err === 'object' && err !== null && 'code' in err)) {
    const code = String((err as { code?: unknown }).code || '');
    const msg = err instanceof Error ? err.message : String(err);
    switch (code) {
      case 'permission-denied':
        return `Permission error (${code}): Unable to access or update room. Ensure you are signed in and Firestore rules are deployed.`;
      case 'unavailable':
      case 'network-request-failed':
        return `Network error (${code}): Could not reach Firebase servers. Check your connection and try again.`;
      case 'not-found':
        return 'Room not found. The host may have closed the lobby.';
      case 'failed-precondition':
        return `Room state changed during update (${code}). Please try again.`;
      case 'auth/operation-not-allowed':
      case 'auth/admin-restricted-operation':
        return 'Guest anonymous authentication is disabled in Firebase Console. Sign in with Google to play Custom Rooms.';
      default:
        return `${fallback} (${code}: ${msg})`;
    }
  }
  return err instanceof Error ? err.message : fallback;
}

export function CustomMultiplayer({
  profile,
  subjects,
  allQuestions,
  initialJoinCode,
  onConsumeInitialJoinCode,
  onBack,
}: CustomMultiplayerProps) {
  const { authReady, firebaseUser, loginWithGoogle, updateLocalProfile, authError } = useAuth();
  const [openRooms, setOpenRooms] = useState<CustomRoom[]>([]);
  const [joinCode, setJoinCode] = useState(initialJoinCode || '');
  const [selectedSubjectId, setSelectedSubjectId] = useState(subjects[0]?.id || 'all');
  const [difficulty, setDifficulty] = useState<Difficulty>('medium');
  const [questionCount, setQuestionCount] = useState(5);
  const [timePerQuestion, setTimePerQuestion] = useState(15);
  const [maxPlayers, setMaxPlayers] = useState(2);

  const [activeRoomCode, setActiveRoomCode] = useState<string | null>(null);
  const [activeRoom, setActiveRoom] = useState<CustomRoom | null>(null);
  const [secondsLeft, setSecondsLeft] = useState(0);
  const [selectedOption, setSelectedOption] = useState<number | null>(null);
  const [roomStreak, setRoomStreak] = useState(0);
  const [busyAction, setBusyAction] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [toast, setToast] = useState<ToastState | null>(null);
  const [copiedLabel, setCopiedLabel] = useState<'code' | 'link' | 'msg' | null>(null);
  const [hubTab, setHubTab] = useState<'create' | 'join'>('join');

  const persistedFinishRef = useRef(false);
  const autoJoinedRef = useRef(false);
  const advancingRef = useRef(false);
  const toastTimerRef = useRef<number | null>(null);

  const myUid = firebaseUser?.uid || auth.currentUser?.uid || profile.uid;

  const showToast = useCallback((type: ToastState['type'], message: string) => {
    setToast({ type, message });
    if (toastTimerRef.current) {
      window.clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = window.setTimeout(() => {
      setToast(null);
    }, 5000);
  }, []);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) {
        window.clearTimeout(toastTimerRef.current);
      }
    };
  }, []);

  // Ensure Firebase Auth user is loaded (or signed in anonymously) before Firestore room mutations
  const ensureRoomAuthUid = useCallback(async (): Promise<string | null> => {
    if (!authReady) {
      const msg = 'Connecting to Firebase Auth... Please wait a moment and try again.';
      setErrorMsg(msg);
      showToast('info', msg);
      return null;
    }

    if (auth.currentUser) {
      const uid = auth.currentUser.uid;
      if (profile.uid !== uid) {
        updateLocalProfile({ ...profile, uid });
      }
      return uid;
    }

    try {
      const cred = await signInAnonymously(auth);
      const uid = cred.user.uid;
      if (profile.uid !== uid) {
        updateLocalProfile({ ...profile, uid });
      }
      return uid;
    } catch (err) {
      console.error('[CustomMultiplayer] Auth initialization failed before room action:', err);
      const msg = formatRoomFirebaseError(
        err,
        'Please connect a Google account to host or join live multiplayer rooms.'
      );
      setErrorMsg(msg);
      showToast('error', msg);
      return null;
    }
  }, [authReady, profile, showToast, updateLocalProfile]);

  // Listen to open waiting rooms in Firestore `rooms` collection for quick join
  useEffect(() => {
    const q = query(
      collection(db, 'rooms'),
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
      (err) => {
        console.error('[CustomMultiplayer] Open rooms listener error:', err);
      }
    );
    return unsub;
  }, []);

  // Single real-time onSnapshot listener on active `rooms/{roomCode}` document
  useEffect(() => {
    if (!activeRoomCode) {
      setActiveRoom(null);
      return;
    }

    const roomRef = doc(db, 'rooms', activeRoomCode);
    const unsubRoom = onSnapshot(
      roomRef,
      (snap) => {
        if (!snap.exists()) {
          setActiveRoom(null);
          setActiveRoomCode(null);
          const closedMsg = 'Room was closed by the host.';
          setErrorMsg(closedMsg);
          showToast('info', closedMsg);
          return;
        }
        const data = { id: snap.id, ...(snap.data() as Omit<CustomRoom, 'id'>) };
        setActiveRoom(data);
      },
      (err) => {
        console.error(`[CustomMultiplayer] Active room listener error (rooms/${activeRoomCode}):`, err);
        const msg = formatRoomFirebaseError(err, 'Failed to sync room state.');
        setErrorMsg(msg);
        showToast('error', msg);
      }
    );

    return () => {
      unsubRoom();
    };
  }, [activeRoomCode, showToast]);

  const players = useMemo<RoomPlayer[]>(() => {
    if (!activeRoom?.players) return [];
    return Object.values(activeRoom.players);
  }, [activeRoom?.players]);

  const sortedPlayers = useMemo(
    () =>
      [...players].sort(
        (a, b) =>
          b.score - a.score ||
          b.correctCount - a.correctCount ||
          (a.joinedAt || 0) - (b.joinedAt || 0)
      ),
    [players]
  );

  const roomQuestions = useMemo<RoomQuestion[]>(
    () => (Array.isArray(activeRoom?.questions) ? activeRoom.questions : []),
    [activeRoom?.questions]
  );

  // Reset local selection when question index advances
  const currentQIdx = activeRoom?.currentQuestionIndex ?? 0;
  useEffect(() => {
    advancingRef.current = false;
    const me = activeRoom?.players?.[myUid];
    if (me && me.lastAnsweredIndex === currentQIdx && me.lastSelectedIndex >= 0) {
      setSelectedOption(me.lastSelectedIndex);
    } else {
      setSelectedOption(null);
    }
  }, [currentQIdx, activeRoom?.roomCode, activeRoom?.players, myUid]);

  // Synchronized countdown timer driven by Firestore questionStartedAt
  useEffect(() => {
    if (!activeRoom || activeRoom.status !== 'playing') {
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
    async (room: CustomRoom, sortedResults: RoomPlayer[]) => {
      if (persistedFinishRef.current) return;
      persistedFinishRef.current = true;

      const myResult = sortedResults.find((r) => r.uid === myUid);
      if (!myResult) return;

      const winner = sortedResults[0] || null;
      const isWinner = winner?.uid === myUid;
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
        uid: myUid,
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

      try {
        const batch = writeBatch(db);
        const userRef = doc(db, 'users', myUid);
        const userSnap = await getDoc(userRef);
        if (userSnap.exists()) {
          batch.update(userRef, {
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

          batch.set(doc(db, 'leaderboard', myUid), {
            uid: myUid,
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
        }

        if (room.hostUid === myUid) {
          batch.set(doc(db, 'customMatches', `${room.roomCode}_${Date.now()}`), {
            roomId: room.roomCode,
            roomCode: room.roomCode,
            hostUid: room.hostUid,
            participantUids: sortedResults.map((r) => r.uid).slice(0, 12),
            winnerUid: winner?.uid || myUid,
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

        await batch.commit();
      } catch (err) {
        console.error('[CustomMultiplayer] Persist match outcome failed:', err);
      }
    },
    [myUid, profile, updateLocalProfile]
  );

  // Trigger final outcome persistence + victory chime when room reaches 'finished'
  useEffect(() => {
    if (activeRoom?.status === 'finished' && sortedPlayers.length > 0 && !persistedFinishRef.current) {
      arenaAudio.playVictory();
      void persistPlayerOutcome(activeRoom, sortedPlayers);
    }
  }, [activeRoom, sortedPlayers, persistPlayerOutcome]);

  // Host orchestrates synced reveal & question progression in Firestore
  useEffect(() => {
    if (!activeRoom || activeRoom.status !== 'playing') return;
    if (activeRoom.hostUid !== myUid) return;
    if (roomQuestions.length === 0) return;

    const qIdx = activeRoom.currentQuestionIndex ?? 0;
    const connectedPlayers = players.filter((p) => p.connected);
    const allAnswered =
      connectedPlayers.length > 0 &&
      connectedPlayers.every((p) => p.lastAnsweredIndex === qIdx);

    if (!activeRoom.revealAnswer && (allAnswered || secondsLeft <= 0)) {
      void updateDoc(doc(db, 'rooms', activeRoom.roomCode), {
        revealAnswer: true,
        updatedAt: serverTimestamp(),
      }).catch((err) => {
        console.error('[CustomMultiplayer] Failed to reveal answer:', err);
      });
      return;
    }

    if (activeRoom.revealAnswer && !advancingRef.current) {
      advancingRef.current = true;
      const timer = window.setTimeout(() => {
        const nextIdx = qIdx + 1;
        if (nextIdx >= roomQuestions.length) {
          void updateDoc(doc(db, 'rooms', activeRoom.roomCode), {
            status: 'finished',
            revealAnswer: false,
            updatedAt: serverTimestamp(),
          }).catch((err) => {
            console.error('[CustomMultiplayer] Failed to finish match:', err);
            advancingRef.current = false;
          });
        } else {
          void updateDoc(doc(db, 'rooms', activeRoom.roomCode), {
            currentQuestionIndex: nextIdx,
            questionStartedAt: Date.now(),
            revealAnswer: false,
            updatedAt: serverTimestamp(),
          }).catch((err) => {
            console.error('[CustomMultiplayer] Failed to advance question:', err);
            advancingRef.current = false;
          });
        }
      }, 2200);
      return () => window.clearTimeout(timer);
    }
  }, [activeRoom, players, roomQuestions.length, secondsLeft, myUid]);

  const buildDeckForRoom = useCallback(
    (subjId: string, diff: Difficulty, count: number): RoomQuestion[] => {
      let pool = allQuestions.filter((q) => q.status === 'published');
      if (subjId !== 'all') {
        const bySubj = pool.filter((q) => q.subjectId === subjId);
        if (bySubj.length >= 3) pool = bySubj;
      }
      const byDiff = pool.filter((q) => q.difficulty === diff);
      if (byDiff.length >= Math.min(3, count)) pool = byDiff;
      const shuffled = [...pool].sort(() => Math.random() - 0.5).slice(0, count);
      return toRoomQuestions(shuffled);
    },
    [allQuestions]
  );

  const handleCreateRoom = async () => {
    setErrorMsg(null);
    arenaAudio.playClick();

    const uid = await ensureRoomAuthUid();
    if (!uid) return;

    const publishedCount = allQuestions.filter((q) => q.status === 'published').length;
    if (publishedCount < 3) {
      const msg = 'At least 3 published questions are required to create a Custom Room.';
      setErrorMsg(msg);
      showToast('error', msg);
      return;
    }

    const selectedQuestions = buildDeckForRoom(selectedSubjectId, difficulty, questionCount);
    if (selectedQuestions.length < 3) {
      const msg = 'Not enough published questions found for a Custom Room.';
      setErrorMsg(msg);
      showToast('error', msg);
      return;
    }

    persistedFinishRef.current = false;
    const subjName =
      selectedSubjectId === 'all'
        ? 'Mixed Tech'
        : subjects.find((s) => s.id === selectedSubjectId)?.name || 'Tech Quiz';

    setBusyAction(true);
    try {
      // Pick a unique 6-character uppercase alphanumeric Room Code and use it directly as the Doc ID
      let roomCode = generateRoomCode();
      for (let attempt = 0; attempt < 5; attempt++) {
        const existingSnap = await getDoc(doc(db, 'rooms', roomCode));
        if (!existingSnap.exists()) break;
        roomCode = generateRoomCode();
      }

      const hostPlayer: RoomPlayer = {
        uid,
        displayName: profile.displayName,
        playerId: profile.playerId,
        avatarUrl: profile.avatarUrl,
        isReady: true,
        score: 0,
        correctCount: 0,
        connected: true,
        lastAnsweredIndex: -1,
        lastSelectedIndex: -1,
        joinedAt: Date.now(),
      };

      await setDoc(doc(db, 'rooms', roomCode), {
        roomCode,
        hostUid: uid,
        hostName: profile.displayName,
        subjectId: selectedSubjectId,
        subjectName: subjName,
        difficulty,
        questionCount: selectedQuestions.length,
        timePerQuestion,
        maxPlayers,
        playerCount: 1,
        status: 'waiting',
        players: {
          [uid]: hostPlayer,
        },
        playerUids: [uid],
        questions: selectedQuestions,
        currentQuestionIndex: 0,
        questionStartedAt: 0,
        revealAnswer: false,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      setActiveRoomCode(roomCode);
      showToast('success', `Room ${roomCode} created! Share the code or invite link.`);
    } catch (err) {
      console.error('[CustomMultiplayer] Create room failed:', err);
      const msg = formatRoomFirebaseError(err, 'Failed to create room.');
      setErrorMsg(msg);
      showToast('error', msg);
    } finally {
      setBusyAction(false);
    }
  };

  const handleJoinRoom = useCallback(
    async (codeRaw: string) => {
      setErrorMsg(null);
      arenaAudio.playClick();

      const uid = await ensureRoomAuthUid();
      if (!uid) return;

      persistedFinishRef.current = false;
      const normalizedCode = codeRaw.trim().toUpperCase();
      setJoinCode(normalizedCode);

      if (!ROOM_CODE_PATTERN.test(normalizedCode)) {
        const msg = 'Enter a valid 6-character alphanumeric Room Code (e.g., HR48K2).';
        setErrorMsg(msg);
        showToast('error', msg);
        return;
      }

      setBusyAction(true);
      try {
        const roomRef = doc(db, 'rooms', normalizedCode);

        await runTransaction(db, async (tx) => {
          const snap = await tx.get(roomRef);
          if (!snap.exists()) {
            throw new RoomActionError('Room not found. Check the 6-character code and try again.');
          }

          const rData = snap.data() as Omit<CustomRoom, 'id'>;
          const playersMap = rData.players || {};
          const uidList = Array.isArray(rData.playerUids) ? rData.playerUids : Object.keys(playersMap);
          const alreadyIn = Boolean(playersMap[uid]) || uidList.includes(uid);

          if (!alreadyIn) {
            if (rData.status === 'playing') {
              throw new RoomActionError('Match already started. You cannot join an active match.');
            }
            if (rData.status === 'finished') {
              throw new RoomActionError('This match has already finished.');
            }
            if (rData.status !== 'waiting') {
              throw new RoomActionError('This room is not currently accepting players.');
            }

            const currentCount = Math.max(uidList.length, Object.keys(playersMap).length);
            if (currentCount >= rData.maxPlayers) {
              throw new RoomActionError('This room is already full.');
            }

            const joiningPlayer: RoomPlayer = {
              uid,
              displayName: profile.displayName,
              playerId: profile.playerId,
              avatarUrl: profile.avatarUrl,
              isReady: false,
              score: 0,
              correctCount: 0,
              connected: true,
              lastAnsweredIndex: -1,
              lastSelectedIndex: -1,
              joinedAt: Date.now(),
            };

            tx.update(roomRef, {
              [`players.${uid}`]: joiningPlayer,
              playerUids: arrayUnion(uid),
              playerCount: Math.min(rData.maxPlayers, currentCount + 1),
              updatedAt: serverTimestamp(),
            });
          } else {
            if (rData.status === 'finished') {
              throw new RoomActionError('This match has already finished.');
            }
            tx.update(roomRef, {
              [`players.${uid}.connected`]: true,
              updatedAt: serverTimestamp(),
            });
          }
        });

        setActiveRoomCode(normalizedCode);
        showToast('success', `Joined room ${normalizedCode}!`);
      } catch (err) {
        console.error(`[CustomMultiplayer] Join room (${normalizedCode}) failed:`, err);
        const msg = formatRoomFirebaseError(err, 'Failed to join room.');
        setErrorMsg(msg);
        showToast('error', msg);
      } finally {
        setBusyAction(false);
      }
    },
    [ensureRoomAuthUid, profile.avatarUrl, profile.displayName, profile.playerId, showToast]
  );

  // Auto-join from shareable ?room=XXXXXX invite URL once authReady settles
  useEffect(() => {
    if (!initialJoinCode || autoJoinedRef.current || !authReady) return;
    autoJoinedRef.current = true;
    const cleanInitial = initialJoinCode.trim().toUpperCase();
    setJoinCode(cleanInitial);
    onConsumeInitialJoinCode?.();
    void handleJoinRoom(cleanInitial);
  }, [initialJoinCode, authReady, onConsumeInitialJoinCode, handleJoinRoom]);

  const handleToggleReady = async () => {
    if (!activeRoom || activeRoom.status !== 'waiting') return;
    const me = activeRoom.players?.[myUid];
    if (!me) return;
    arenaAudio.playClick();
    try {
      await updateDoc(doc(db, 'rooms', activeRoom.roomCode), {
        [`players.${myUid}.isReady`]: !me.isReady,
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      console.error('[CustomMultiplayer] Toggle ready failed:', err);
      const msg = formatRoomFirebaseError(err, 'Unable to update ready status.');
      setErrorMsg(msg);
      showToast('error', msg);
    }
  };

  const handleStartMatch = async () => {
    if (!activeRoom || activeRoom.hostUid !== myUid) return;
    arenaAudio.playClick();
    setErrorMsg(null);
    setBusyAction(true);

    try {
      const deck =
        activeRoom.questions && activeRoom.questions.length >= 3
          ? activeRoom.questions
          : buildDeckForRoom(
              activeRoom.subjectId,
              activeRoom.difficulty,
              activeRoom.questionCount
            );

      if (deck.length < 3) {
        throw new RoomActionError('Not enough published questions available to start the match.');
      }

      await updateDoc(doc(db, 'rooms', activeRoom.roomCode), {
        status: 'playing',
        questions: deck,
        questionCount: deck.length,
        currentQuestionIndex: 0,
        questionStartedAt: Date.now(),
        revealAnswer: false,
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      console.error('[CustomMultiplayer] Start match failed:', err);
      const msg = formatRoomFirebaseError(err, 'Unable to start match.');
      setErrorMsg(msg);
      showToast('error', msg);
    } finally {
      setBusyAction(false);
    }
  };

  const handleSubmitAnswer = useCallback(
    async (idx: number) => {
      if (!activeRoom || activeRoom.status !== 'playing' || activeRoom.revealAnswer) return;
      const qIdx = activeRoom.currentQuestionIndex ?? 0;
      const q = roomQuestions[qIdx];
      const me = activeRoom.players?.[myUid];
      if (!q || !me || me.lastAnsweredIndex === qIdx || selectedOption !== null) return;
      if (idx < 0 || idx >= q.options.length) return;

      setSelectedOption(idx);
      const isCorrect = idx === q.correctIndex;
      if (isCorrect) {
        const nextStreak = roomStreak + 1;
        setRoomStreak(nextStreak);
        if (nextStreak >= 2) {
          arenaAudio.playStreak(nextStreak);
        } else {
          arenaAudio.playCorrect();
        }
      } else {
        setRoomStreak(0);
        arenaAudio.playWrong();
      }

      const pointsEarned = isCorrect ? Math.round(100 + secondsLeft * 5) : 0;
      try {
        await updateDoc(doc(db, 'rooms', activeRoom.roomCode), {
          [`players.${myUid}.score`]: me.score + pointsEarned,
          [`players.${myUid}.correctCount`]: me.correctCount + (isCorrect ? 1 : 0),
          [`players.${myUid}.lastAnsweredIndex`]: qIdx,
          [`players.${myUid}.lastSelectedIndex`]: idx,
          updatedAt: serverTimestamp(),
        });
      } catch (err) {
        console.error('[CustomMultiplayer] Submit answer failed:', err);
        showToast('error', formatRoomFirebaseError(err, 'Failed to sync your answer.'));
      }
    },
    [activeRoom, roomQuestions, myUid, selectedOption, roomStreak, secondsLeft, showToast]
  );

  // Desktop keyboard shortcuts (1-4) during live custom match
  useEffect(() => {
    if (!activeRoom || activeRoom.status !== 'playing' || activeRoom.revealAnswer) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }
      if (['1', '2', '3', '4'].includes(e.key)) {
        e.preventDefault();
        void handleSubmitAnswer(Number(e.key) - 1);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeRoom, handleSubmitAnswer]);

  // Reset room streak when leaving or starting a fresh waiting lobby
  useEffect(() => {
    if (!activeRoom || activeRoom.status === 'waiting') {
      setRoomStreak(0);
    }
  }, [activeRoom]);

  const handleLeaveRoom = async () => {
    if (!activeRoom) {
      setActiveRoomCode(null);
      return;
    }
    arenaAudio.playClick();
    const roomCode = activeRoom.roomCode;
    const isHost = activeRoom.hostUid === myUid;
    const roomStatus = activeRoom.status;
    const currentCount = players.length;

    setActiveRoomCode(null);
    setActiveRoom(null);

    if (auth.currentUser) {
      try {
        if (isHost && roomStatus === 'waiting') {
          await deleteDoc(doc(db, 'rooms', roomCode));
        } else if (roomStatus === 'waiting') {
          await updateDoc(doc(db, 'rooms', roomCode), {
            [`players.${myUid}`]: deleteField(),
            playerUids: arrayRemove(myUid),
            playerCount: Math.max(0, currentCount - 1),
            updatedAt: serverTimestamp(),
          });
        } else if (roomStatus === 'playing') {
          await updateDoc(doc(db, 'rooms', roomCode), {
            [`players.${myUid}.connected`]: false,
            updatedAt: serverTimestamp(),
          });
        }
      } catch (err) {
        console.error('[CustomMultiplayer] Leave room cleanup error:', err);
      }
    }
  };

  const handleCopy = async (text: string, type: 'code' | 'link' | 'msg') => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedLabel(type);
      showToast(
        'success',
        type === 'code'
          ? 'Room code copied to clipboard.'
          : type === 'link'
            ? 'Invite link copied to clipboard.'
            : 'Invite message copied to clipboard.'
      );
      window.setTimeout(() => setCopiedLabel(null), 1800);
    } catch {
      showToast('info', 'Copy failed — please copy manually.');
    }
  };

  const toastBanner = toast && (
    <div
      role="alert"
      className={`fixed bottom-24 lg:bottom-6 right-4 left-4 sm:left-auto sm:max-w-md z-50 rounded-2xl border backdrop-blur-xl px-4 py-3 shadow-2xl flex items-start gap-3 ${
        toast.type === 'error'
          ? 'bg-rose-950/90 border-rose-500/50 text-rose-100'
          : toast.type === 'success'
            ? 'bg-emerald-950/90 border-emerald-500/50 text-emerald-100'
            : 'bg-slate-900/95 border-cyan-400/40 text-cyan-100'
      }`}
    >
      {toast.type === 'error' ? (
        <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
      ) : (
        <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
      )}
      <span className="text-xs leading-relaxed flex-1">{toast.message}</span>
      <button
        type="button"
        onClick={() => setToast(null)}
        aria-label="Dismiss notification"
        className="text-slate-400 hover:text-white cursor-pointer"
      >
        <X className="w-4 h-4" />
      </button>
    </div>
  );

  // --- 1. Render Final Results Podium ---
  if (activeRoom && activeRoom.status === 'finished') {
    const winner = sortedPlayers[0] || null;
    return (
      <div className="h-full scroll-inner md:overflow-visible max-w-2xl mx-auto space-y-5">
        {toastBanner}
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
                      {r.displayName} {r.uid === myUid ? '(You)' : ''}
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

  // --- 2. Render Active Playing Match ---
  if (activeRoom && activeRoom.status === 'playing') {
    const qIdx = activeRoom.currentQuestionIndex ?? 0;
    const q = roomQuestions[qIdx];
    const me = activeRoom.players?.[myUid];
    const hasAnswered = me?.lastAnsweredIndex === qIdx || selectedOption !== null;
    const isReveal = Boolean(activeRoom.revealAnswer);

    if (!q) {
      return (
        <div className="max-w-xl mx-auto glass-panel-accent rounded-3xl p-8 text-center space-y-3">
          {toastBanner}
          <div className="mx-auto w-8 h-8 rounded-full border-2 border-cyan-400 border-t-transparent animate-spin" />
          <p className="text-sm text-slate-300">Syncing room question deck...</p>
        </div>
      );
    }

    return (
      <div className="h-full scroll-inner md:overflow-visible max-w-4xl mx-auto grid grid-cols-1 lg:grid-cols-12 gap-4 md:gap-5 content-start">
        {toastBanner}
        <div className="lg:col-span-8 space-y-4">
          <div className="glass-panel-accent rounded-3xl p-4 sm:p-5 flex items-center justify-between">
            <div>
              <div className="text-xs text-slate-400">
                Room {activeRoom.roomCode} · {activeRoom.subjectName}
              </div>
              <div className="font-mono-num text-sm sm:text-base font-bold text-white mt-0.5 flex items-center gap-2.5 flex-wrap">
                <span>
                  Question {qIdx + 1} of {roomQuestions.length}
                </span>
                {roomStreak >= 2 && (
                  <span className="inline-flex items-center gap-1 rounded-lg bg-amber-500/18 border border-amber-400/45 px-2 py-0.5 text-xs font-bold text-amber-200">
                    <Flame className="w-3.5 h-3.5 text-amber-400" />
                    {roomStreak}x Streak
                  </span>
                )}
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
                    {!hasAnswered && !isReveal && (
                      <kbd className="hidden lg:inline-flex items-center justify-center w-6 h-6 rounded-md bg-white/[0.04] border border-white/[0.1] font-mono-num text-[10px] font-semibold text-slate-400 shrink-0">
                        {idx + 1}
                      </kbd>
                    )}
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
                        {p.displayName} {p.uid === myUid ? '(You)' : ''}
                      </div>
                      <div className="text-[11px] text-slate-400">
                        {!p.connected ? 'Disconnected' : answeredThisQ ? 'Locked In' : 'Thinking'}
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
    const isHost = activeRoom.hostUid === myUid;
    const me = activeRoom.players?.[myUid];
    const connectedCount = players.filter((p) => p.connected).length;
    const readyGuestsCount = players.filter(
      (p) => p.uid !== activeRoom.hostUid && p.connected && p.isReady
    ).length;
    const totalGuestsCount = players.filter(
      (p) => p.uid !== activeRoom.hostUid && p.connected
    ).length;
    const inviteLink =
      typeof window !== 'undefined'
        ? `${window.location.origin}/?room=${activeRoom.roomCode}`
        : activeRoom.roomCode;

    return (
      <div className="h-full scroll-inner md:overflow-visible max-w-3xl mx-auto space-y-4 md:space-y-5">
        {toastBanner}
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
            <div className="rounded-xl bg-rose-500/10 border border-rose-500/30 px-4 py-3 text-xs text-rose-300 flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}

          {/* Player Roster */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between text-xs text-slate-400">
              <span>
                Players ({players.length}/{activeRoom.maxPlayers})
              </span>
              <span className="inline-flex items-center gap-1.5 text-emerald-400">
                <Wifi className="w-3.5 h-3.5" />
                Real-time Cloud Lobby
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {sortedPlayers.map((p) => (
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
                        <span>
                          {p.displayName} {p.uid === myUid ? '(You)' : ''}
                        </span>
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
                    {p.uid === activeRoom.hostUid ? 'Host' : p.isReady ? 'Ready' : 'Joined'}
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
                disabled={busyAction || connectedCount < 2}
                onClick={() => void handleStartMatch()}
                className="inline-flex items-center gap-2 rounded-xl btn-arena-primary disabled:opacity-50 px-6 py-2.5 text-sm font-semibold text-white min-h-[46px] cursor-pointer"
              >
                <Play className="w-4 h-4" />
                {busyAction
                  ? 'Starting Match...'
                  : connectedCount < 2
                    ? `Waiting for Opponent (${connectedCount}/${activeRoom.maxPlayers})`
                    : readyGuestsCount < totalGuestsCount
                      ? `Start Match (${readyGuestsCount}/${totalGuestsCount} Ready)`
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
    <div className="h-full flex flex-col min-h-0 gap-3 md:h-auto md:block md:space-y-5">
      {toastBanner}
      <div className="shrink-0 flex items-center justify-between gap-3">
        <div className="min-w-0">
          <h2 className="font-display text-xl sm:text-3xl font-extrabold text-white tracking-tight">
            Custom Rooms
          </h2>
          <p className="text-xs sm:text-sm text-slate-400 truncate">
            6-character invite code &amp; live 1v1 duels.
          </p>
        </div>
        <button
          type="button"
          onClick={onBack}
          className="shrink-0 rounded-xl glass-panel hover:border-white/20 px-4 py-2 text-xs font-semibold text-slate-300 hover:text-white min-h-[44px] md:min-h-[42px] cursor-pointer"
        >
          Back
        </button>
      </div>

      {/* Mobile Create / Join Segmented Switcher */}
      <div
        role="tablist"
        aria-label="Custom room actions"
        className="md:hidden shrink-0 grid grid-cols-2 gap-1 p-1 rounded-2xl glass-panel"
      >
        {(
          [
            { id: 'join', label: 'Join Room' },
            { id: 'create', label: 'Create Room' },
          ] as const
        ).map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            aria-selected={hubTab === t.id}
            onClick={() => {
              arenaAudio.playClick();
              setHubTab(t.id);
            }}
            className={`min-h-[40px] rounded-xl text-xs font-semibold transition-all cursor-pointer ${
              hubTab === t.id ? 'btn-arena-primary text-white' : 'text-slate-400'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {authReady && !firebaseUser && (
        <div className="shrink-0 glass-panel-accent rounded-2xl p-3.5 sm:p-4 flex flex-wrap items-center justify-between gap-2.5">
          <div className="text-[11px] sm:text-xs text-cyan-100">
            Sign in with Google to host and join cross-device multiplayer rooms.
          </div>
          <button
            type="button"
            onClick={() => void loginWithGoogle()}
            className="rounded-xl bg-white hover:bg-slate-100 text-slate-900 px-3.5 py-2 text-xs font-semibold min-h-[40px] cursor-pointer"
          >
            Sign In
          </button>
        </div>
      )}

      {(errorMsg || authError) && (
        <div className="shrink-0 rounded-xl bg-rose-500/10 border border-rose-500/30 px-3.5 py-2.5 text-xs text-rose-300 flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>{errorMsg || authError}</span>
        </div>
      )}

      <div className="flex-1 min-h-0 scroll-inner md:overflow-visible grid grid-cols-1 lg:grid-cols-12 gap-4 md:gap-5">
        {/* Create Room Panel */}
        <div
          className={`lg:col-span-7 glass-panel-accent rounded-2xl md:rounded-3xl p-4 sm:p-6 space-y-4 md:space-y-5 h-fit ${
            hubTab === 'create' ? 'block' : 'hidden md:block'
          }`}
        >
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
            disabled={busyAction || !authReady}
            onClick={() => void handleCreateRoom()}
            className="w-full min-h-[50px] rounded-xl btn-arena-primary disabled:opacity-60 text-sm font-semibold text-white cursor-pointer"
          >
            {!authReady
              ? 'Initializing Session...'
              : busyAction
                ? 'Creating Room...'
                : 'Create Room & Get 6-Character Code'}
          </button>
        </div>

        {/* Join by Code + Open Rooms */}
        <div
          className={`lg:col-span-5 space-y-4 md:space-y-5 ${
            hubTab === 'join' ? 'block' : 'hidden md:block'
          }`}
        >
          <div className="glass-panel-accent rounded-3xl p-5 sm:p-6 space-y-3">
            <h3 className="font-display text-lg font-bold text-white">Join Room by Code</h3>
            <div className="flex gap-2">
              <input
                type="text"
                maxLength={10}
                value={joinCode}
                onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !busyAction && authReady) {
                    void handleJoinRoom(joinCode);
                  }
                }}
                placeholder="HR48K2"
                className="flex-1 rounded-xl glass-inset px-4 py-2.5 font-mono-num text-sm uppercase tracking-widest text-white min-h-[46px]"
              />
              <button
                type="button"
                disabled={busyAction || !authReady}
                onClick={() => void handleJoinRoom(joinCode)}
                className="rounded-xl bg-cyan-400 hover:bg-cyan-300 px-5 text-sm font-semibold text-slate-950 min-h-[46px] cursor-pointer disabled:opacity-60 transition-colors"
              >
                {busyAction ? 'Joining...' : 'Join'}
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
                {openRooms.map((r) => {
                  const activeCount = Math.max(
                    r.playerUids?.length || 0,
                    Object.keys(r.players || {}).length,
                    r.playerCount || 0
                  );
                  return (
                    <div
                      key={r.id}
                      className="flex items-center justify-between py-3 first:pt-0 last:pb-0 gap-3"
                    >
                      <div className="min-w-0">
                        <div className="text-sm font-semibold text-white truncate">
                          {r.hostName}&apos;s Room ({r.roomCode})
                        </div>
                        <div className="text-xs text-slate-400">
                          {r.subjectName} · {r.questionCount}Q · {activeCount}/{r.maxPlayers}
                        </div>
                      </div>
                      <button
                        type="button"
                        disabled={busyAction || !authReady}
                        onClick={() => void handleJoinRoom(r.roomCode)}
                        className="rounded-xl glass-inset hover:border-cyan-400/40 px-3.5 py-2 text-xs font-semibold text-cyan-300 shrink-0 cursor-pointer disabled:opacity-60"
                      >
                        Join
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
