import { useCallback, useEffect, useRef, useState } from 'react';
import {
  CheckCircle2,
  Clock,
  Copy,
  Crown,
  LogOut,
  Play,
  Plus,
  Share2,
  Users,
  Wifi,
  WifiOff,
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
import { auth, db } from '../lib/firebase';
import { arenaAudio } from '../lib/audio';
import { computeLevelState, generateRoomCode } from '../lib/progression';
import type { CustomRoom, Difficulty, Question, Subject, UserPublic } from '../types/arena';

interface LivePlayer {
  uid: string;
  displayName: string;
  playerId: string;
  avatarUrl: string;
  isReady: boolean;
  score: number;
  correctCount: number;
  connected: boolean;
  hasAnsweredCurrent: boolean;
}

interface LiveQuestion {
  index: number;
  total: number;
  id: string;
  questionText: string;
  imageUrl: string;
  options: string[];
  endsAt: number;
  serverNow: number;
}

interface LiveRoomState {
  roomId: string;
  roomCode: string;
  hostUid: string;
  subjectId: string;
  subjectName: string;
  difficulty: Difficulty;
  questionCount: number;
  timePerQuestion: number;
  maxPlayers: number;
  status: 'waiting' | 'in_progress' | 'finished';
  players: LivePlayer[];
  currentQuestion: LiveQuestion | null;
}

interface CustomMultiplayerProps {
  profile: UserPublic;
  subjects: Subject[];
  allQuestions: Question[];
  onBack: () => void;
}

export function CustomMultiplayer({
  profile,
  subjects,
  allQuestions,
  onBack,
}: CustomMultiplayerProps) {
  const [openRooms, setOpenRooms] = useState<CustomRoom[]>([]);
  const [joinCode, setJoinCode] = useState('');
  const [selectedSubjectId, setSelectedSubjectId] = useState(subjects[0]?.id || 'all');
  const [difficulty, setDifficulty] = useState<Difficulty>('medium');
  const [questionCount, setQuestionCount] = useState(5);
  const [timePerQuestion, setTimePerQuestion] = useState(15);
  const [maxPlayers, setMaxPlayers] = useState(6);

  const [wsConnected, setWsConnected] = useState(false);
  const [liveRoom, setLiveRoom] = useState<LiveRoomState | null>(null);
  const [selectedOption, setSelectedOption] = useState<number | null>(null);
  const [revealData, setRevealData] = useState<{
    correctIndex: number;
    explanation: string;
  } | null>(null);
  const [finalResults, setFinalResults] = useState<{
    results: Array<{
      uid: string;
      displayName: string;
      playerId: string;
      avatarUrl: string;
      score: number;
      correctCount: number;
    }>;
    winner: { uid: string; displayName: string } | null;
  } | null>(null);
  const [secondsLeft, setSecondsLeft] = useState(0);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [copiedCode, setCopiedCode] = useState(false);

  const wsRef = useRef<WebSocket | null>(null);
  const activeRoomCodeRef = useRef<string | null>(null);
  const pendingActionRef = useRef<(() => void) | null>(null);
  const persistedFinishRef = useRef(false);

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

  const persistPlayerOutcome = useCallback(
    async (
      room: LiveRoomState,
      results: Array<{
        uid: string;
        displayName: string;
        playerId: string;
        avatarUrl: string;
        score: number;
        correctCount: number;
      }>,
      winner: { uid: string; displayName: string } | null
    ) => {
      if (persistedFinishRef.current) return;
      persistedFinishRef.current = true;

      const myResult = results.find((r) => r.uid === profile.uid);
      if (!myResult) return;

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
        batch.set(doc(db, 'customMatches', `${room.roomId}_${Date.now()}`), {
          roomId: room.roomId,
          roomCode: room.roomCode,
          hostUid: room.hostUid,
          participantUids: results.map((r) => r.uid).slice(0, 12),
          winnerUid: winner?.uid || profile.uid,
          winnerName: winner?.displayName || profile.displayName,
          subjectName: room.subjectName,
          results: results.slice(0, 12),
          createdAt: serverTimestamp(),
        });
        batch.update(doc(db, 'customRooms', room.roomId), {
          status: 'finished',
          updatedAt: serverTimestamp(),
        });
      }

      await batch.commit().catch(() => {});
    },
    [profile]
  );

  // Manage WebSocket connection + auto-reconnect
  useEffect(() => {
    let closedByUnmount = false;
    let reconnectTimer: number | null = null;
    let reconnectAttempts = 0;

    const connectWs = async () => {
      const user = auth.currentUser;
      if (!user || closedByUnmount || reconnectAttempts > 3) return;
      const token = await user.getIdToken();
      const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const ws = new WebSocket(`${proto}//${window.location.host}/ws`);
      wsRef.current = ws;

      ws.onopen = () => {
        reconnectAttempts = 0;
        ws.send(JSON.stringify({ type: 'auth', token }));
      };

      ws.onerror = () => {
        reconnectAttempts++;
        try {
          ws.close();
        } catch {}
      };

      ws.onmessage = (event) => {
        let msg: Record<string, unknown>;
        try {
          msg = JSON.parse(event.data as string) as Record<string, unknown>;
        } catch {
          return;
        }

        if (msg.type === 'auth:ok') {
          setWsConnected(true);
          if (pendingActionRef.current) {
            const fn = pendingActionRef.current;
            pendingActionRef.current = null;
            fn();
          } else if (activeRoomCodeRef.current) {
            // Reconnect seamlessly to active room
            ws.send(
              JSON.stringify({
                type: 'room:join',
                roomCode: activeRoomCodeRef.current,
                displayName: profile.displayName,
                playerId: profile.playerId,
                avatarUrl: profile.avatarUrl,
              })
            );
          }
          return;
        }

        if (msg.type === 'error') {
          setErrorMsg(String(msg.message || 'Multiplayer error.'));
          return;
        }

        if (msg.room) {
          const nextRoom = msg.room as LiveRoomState;
          setLiveRoom(nextRoom);
          activeRoomCodeRef.current = nextRoom.roomCode;
        }

        if (msg.type === 'room:question') {
          setSelectedOption(null);
          setRevealData(null);
          const nextRoom = msg.room as LiveRoomState;
          if (nextRoom.currentQuestion) {
            const deltaSec = Math.max(
              0,
              Math.ceil((nextRoom.currentQuestion.endsAt - nextRoom.currentQuestion.serverNow) / 1000)
            );
            setSecondsLeft(deltaSec);
          }
        }

        if (msg.type === 'room:question_reveal') {
          setRevealData({
            correctIndex: Number(msg.correctIndex),
            explanation: String(msg.explanation || ''),
          });
        }

        if (msg.type === 'room:finished') {
          const nextRoom = msg.room as LiveRoomState;
          const results = (msg.results || []) as Array<{
            uid: string;
            displayName: string;
            playerId: string;
            avatarUrl: string;
            score: number;
            correctCount: number;
          }>;
          const winner = (msg.winner || null) as { uid: string; displayName: string } | null;
          setFinalResults({ results, winner });
          arenaAudio.playVictory();
          void persistPlayerOutcome(nextRoom, results, winner);
        }
      };

      ws.onclose = () => {
        setWsConnected(false);
        if (!closedByUnmount && reconnectAttempts <= 3) {
          reconnectTimer = window.setTimeout(() => {
            void connectWs();
          }, 3000);
        }
      };
    };

    void connectWs();

    return () => {
      closedByUnmount = true;
      if (reconnectTimer) window.clearTimeout(reconnectTimer);
      if (wsRef.current) {
        try {
          wsRef.current.close();
        } catch {}
        wsRef.current = null;
      }
    };
  }, [profile.displayName, profile.playerId, profile.avatarUrl, persistPlayerOutcome]);

  // Local 1s countdown tick for current question
  useEffect(() => {
    if (!liveRoom || liveRoom.status !== 'in_progress' || secondsLeft <= 0) return;
    const t = window.setTimeout(() => {
      setSecondsLeft((s) => Math.max(0, s - 1));
    }, 1000);
    return () => window.clearTimeout(t);
  }, [liveRoom, secondsLeft]);

  const sendWs = (payload: Record<string, unknown>) => {
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify(payload));
    }
  };

  const handleCreateRoom = async () => {
    setErrorMsg(null);
    arenaAudio.playClick();
    persistedFinishRef.current = false;
    setFinalResults(null);

    let pool = allQuestions.filter((q) => q.status === 'published');
    if (selectedSubjectId !== 'all') {
      const bySubj = pool.filter((q) => q.subjectId === selectedSubjectId);
      if (bySubj.length > 0) pool = bySubj;
    }
    const byDiff = pool.filter((q) => q.difficulty === difficulty);
    if (byDiff.length >= Math.min(3, questionCount)) pool = byDiff;

    if (pool.length === 0) {
      setErrorMsg('No published questions available yet. Ask Admin to seed or add questions.');
      return;
    }

    const shuffled = [...pool].sort(() => Math.random() - 0.5).slice(0, questionCount);
    const roomCode = generateRoomCode();
    const roomId = `room_${roomCode}_${Date.now()}`;
    const subjName =
      selectedSubjectId === 'all'
        ? 'Mixed Tech'
        : subjects.find((s) => s.id === selectedSubjectId)?.name || 'Tech Quiz';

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
        joinedAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      const emitCreate = () => {
        sendWs({
          type: 'room:create',
          roomId,
          roomCode,
          subjectId: selectedSubjectId,
          subjectName: subjName,
          difficulty,
          timePerQuestion,
          maxPlayers,
          displayName: profile.displayName,
          playerId: profile.playerId,
          avatarUrl: profile.avatarUrl,
          questions: shuffled,
        });
      };

      if (wsConnected) {
        emitCreate();
      } else {
        // Fallback when WebSocket is not connected: initialize room locally
        setLiveRoom({
          roomId,
          roomCode,
          hostUid: profile.uid,
          subjectId: selectedSubjectId,
          subjectName: subjName,
          difficulty,
          questionCount: shuffled.length,
          timePerQuestion,
          maxPlayers,
          status: 'waiting',
          players: [
            {
              uid: profile.uid,
              displayName: profile.displayName,
              playerId: profile.playerId,
              avatarUrl: profile.avatarUrl,
              isReady: true,
              score: 0,
              correctCount: 0,
              connected: true,
              hasAnsweredCurrent: false,
            },
          ],
          currentQuestion: shuffled[0]
            ? {
                index: 0,
                total: shuffled.length,
                id: shuffled[0].id,
                questionText: shuffled[0].questionText,
                imageUrl: shuffled[0].imageUrl || '',
                options: shuffled[0].options,
                endsAt: Date.now() + timePerQuestion * 1000,
                serverNow: Date.now(),
              }
            : null,
        });
        activeRoomCodeRef.current = roomCode;
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to create room.');
    }
  };

  const handleJoinRoom = async (codeRaw: string) => {
    setErrorMsg(null);
    arenaAudio.playClick();
    persistedFinishRef.current = false;
    setFinalResults(null);
    const code = codeRaw.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);
    if (code.length !== 6) {
      setErrorMsg('Enter a valid 6-character Room Code.');
      return;
    }

    // Update Firestore room player record if room exists
    try {
      const snap = await getDocs(
        query(collection(db, 'customRooms'), where('status', '==', 'waiting'), limit(50))
      );
      const rDoc = snap.docs.find((d) => (d.data() as CustomRoom).roomCode === code);
      if (rDoc) {
        const rData = rDoc.data() as CustomRoom;
        await setDoc(doc(db, 'customRooms', rDoc.id, 'players', profile.uid), {
          uid: profile.uid,
          displayName: profile.displayName,
          playerId: profile.playerId,
          avatarUrl: profile.avatarUrl,
          isReady: false,
          score: 0,
          correctCount: 0,
          connected: true,
          joinedAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        await updateDoc(doc(db, 'customRooms', rDoc.id), {
          playerCount: Math.min(rData.maxPlayers, rData.playerCount + 1),
          updatedAt: serverTimestamp(),
        }).catch(() => {});
      }
    } catch {
      // Room might still be active in WebSocket server memory
    }

    if (wsConnected) {
      sendWs({
        type: 'room:join',
        roomCode: code,
        displayName: profile.displayName,
        playerId: profile.playerId,
        avatarUrl: profile.avatarUrl,
      });
    } else {
      try {
        const snap = await getDocs(
          query(collection(db, 'customRooms'), where('status', '==', 'waiting'), limit(50))
        );
        const rDoc = snap.docs.find((d) => (d.data() as CustomRoom).roomCode === code);
        if (rDoc) {
          const rData = rDoc.data() as CustomRoom;
          const qSnap = await getDocs(query(collection(db, 'questions'), limit(200)));
          const allQ = qSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Question, 'id'>) }));
          const roomQuestions = allQ.filter((q) => rData.questionIds.includes(q.id));

          setLiveRoom({
            roomId: rDoc.id,
            roomCode: rData.roomCode,
            hostUid: rData.hostUid,
            subjectId: rData.subjectId,
            subjectName: rData.subjectName,
            difficulty: rData.difficulty,
            questionCount: rData.questionCount,
            timePerQuestion: rData.timePerQuestion,
            maxPlayers: rData.maxPlayers,
            status: rData.status,
            players: [
              {
                uid: profile.uid,
                displayName: profile.displayName,
                playerId: profile.playerId,
                avatarUrl: profile.avatarUrl,
                isReady: true,
                score: 0,
                correctCount: 0,
                connected: true,
                hasAnsweredCurrent: false,
              },
            ],
            currentQuestion: roomQuestions[0]
              ? {
                  index: 0,
                  total: roomQuestions.length,
                  id: roomQuestions[0].id,
                  questionText: roomQuestions[0].questionText,
                  imageUrl: roomQuestions[0].imageUrl || '',
                  options: roomQuestions[0].options,
                  endsAt: Date.now() + rData.timePerQuestion * 1000,
                  serverNow: Date.now(),
                }
              : null,
          });
          activeRoomCodeRef.current = rData.roomCode;
        } else {
          setErrorMsg('Room not found or already started.');
        }
      } catch {
        setErrorMsg('Failed to join room.');
      }
    }
  };

  const handleLeaveRoom = async () => {
    if (!liveRoom) return;
    arenaAudio.playClick();
    sendWs({ type: 'room:leave' });
    activeRoomCodeRef.current = null;
    if (liveRoom.hostUid === profile.uid && liveRoom.status === 'waiting') {
      await deleteDoc(doc(db, 'customRooms', liveRoom.roomId)).catch(() => {});
    }
    setLiveRoom(null);
    setFinalResults(null);
  };

  const handleCopyCode = async (code: string) => {
    try {
      await navigator.clipboard.writeText(code);
      setCopiedCode(true);
      window.setTimeout(() => setCopiedCode(false), 1800);
    } catch {
      // ignore clipboard errors
    }
  };

  // --- Render Final Results Podium ---
  if (liveRoom && finalResults) {
    return (
      <div className="max-w-2xl mx-auto space-y-5">
        <div className="rounded-2xl bg-[#0D1323] border border-slate-800 p-6 sm:p-8 text-center space-y-5">
          <div className="mx-auto w-14 h-14 rounded-2xl bg-amber-500/15 border border-amber-500/40 flex items-center justify-center text-amber-400">
            <Crown className="w-7 h-7" />
          </div>
          <div>
            <div className="text-xs text-slate-400 uppercase tracking-wider">
              Room {liveRoom.roomCode} · {liveRoom.subjectName}
            </div>
            <h2 className="font-display text-2xl sm:text-3xl font-bold text-white mt-1">
              {finalResults.winner ? `${finalResults.winner.displayName} Wins!` : 'Match Finished'}
            </h2>
          </div>

          <div className="space-y-2.5 text-left">
            {finalResults.results.map((r, idx) => (
              <div
                key={r.uid}
                className={`flex items-center justify-between rounded-xl border p-3.5 ${
                  idx === 0
                    ? 'bg-amber-500/10 border-amber-500/40'
                    : 'bg-[#090E1B] border-slate-800'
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
                    className="w-9 h-9 rounded-lg object-cover"
                  />
                  <div className="min-w-0">
                    <div className="text-sm font-semibold text-white truncate">
                      {r.displayName}
                    </div>
                    <div className="text-xs text-slate-400 font-mono-num">
                      {r.correctCount}/{liveRoom.questionCount} correct
                    </div>
                  </div>
                </div>
                <div className="font-mono-num text-base font-bold text-blue-300">
                  {r.score} pts
                </div>
              </div>
            ))}
          </div>

          <button
            type="button"
            onClick={() => void handleLeaveRoom()}
            className="w-full min-h-[46px] rounded-xl bg-blue-600 hover:bg-blue-500 text-sm font-semibold text-white cursor-pointer"
          >
            Back to Custom Lobby
          </button>
        </div>
      </div>
    );
  }

  // --- Render Active In-Progress Match ---
  if (liveRoom && liveRoom.status === 'in_progress' && liveRoom.currentQuestion) {
    const q = liveRoom.currentQuestion;
    const me = liveRoom.players.find((p) => p.uid === profile.uid);
    const hasAnswered = Boolean(me?.hasAnsweredCurrent) || selectedOption !== null;

    return (
      <div className="max-w-4xl mx-auto grid grid-cols-1 lg:grid-cols-12 gap-5">
        <div className="lg:col-span-8 space-y-4">
          <div className="rounded-2xl bg-[#0D1323] border border-slate-800 p-4 flex items-center justify-between">
            <div>
              <div className="text-xs text-slate-400">
                Room {liveRoom.roomCode} · {liveRoom.subjectName}
              </div>
              <div className="font-mono-num text-sm font-bold text-white">
                Question {q.index + 1} of {q.total}
              </div>
            </div>
            <div className="flex items-center gap-2 font-mono-num text-lg font-bold text-blue-300 px-3 py-1.5 rounded-xl bg-[#090E1B] border border-slate-800">
              <Clock className="w-4 h-4" />
              <span>{secondsLeft}s</span>
            </div>
          </div>

          <div className="rounded-2xl bg-[#0D1323] border border-slate-800 p-5 sm:p-6 space-y-5">
            <h2 className="font-display text-lg sm:text-2xl font-bold text-white">
              {q.questionText}
            </h2>

            {q.imageUrl && (
              <img
                src={q.imageUrl}
                alt="Question visual"
                referrerPolicy="no-referrer"
                className="rounded-xl max-h-52 mx-auto object-contain border border-slate-800"
              />
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {q.options.map((opt, idx) => {
                let cls =
                  'bg-[#090E1B] border-slate-800 hover:border-blue-500/60 text-slate-100';
                if (revealData) {
                  if (idx === revealData.correctIndex) {
                    cls = 'bg-emerald-500/15 border-emerald-500 text-emerald-200';
                  } else if (selectedOption === idx) {
                    cls = 'bg-rose-500/15 border-rose-500 text-rose-200';
                  } else {
                    cls = 'bg-[#090E1B] border-slate-800/50 text-slate-500';
                  }
                } else if (selectedOption === idx) {
                  cls = 'bg-blue-500/20 border-blue-500 text-blue-200';
                }

                return (
                  <button
                    key={idx}
                    type="button"
                    disabled={hasAnswered || Boolean(revealData)}
                    onClick={() => {
                      arenaAudio.playClick();
                      setSelectedOption(idx);
                      sendWs({
                        type: 'room:answer',
                        questionIndex: q.index,
                        selectedIndex: idx,
                      });
                    }}
                    className={`min-h-[54px] w-full text-left rounded-xl border px-4 py-3 text-sm font-medium flex items-center gap-3 cursor-pointer disabled:cursor-default ${cls}`}
                  >
                    <span className="font-mono-num text-xs font-bold w-7 h-7 rounded-lg bg-slate-800 flex items-center justify-center shrink-0">
                      {String.fromCharCode(65 + idx)}
                    </span>
                    <span className="flex-1">{opt}</span>
                  </button>
                );
              })}
            </div>

            {revealData && revealData.explanation && (
              <div className="rounded-xl bg-blue-500/10 border border-blue-500/30 p-3 text-xs text-blue-200">
                {revealData.explanation}
              </div>
            )}
          </div>
        </div>

        {/* Live Match Standings */}
        <div className="lg:col-span-4 rounded-2xl bg-[#0D1323] border border-slate-800 p-4 space-y-3 h-fit">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span className="font-semibold text-white">Live Standings</span>
            <span className="inline-flex items-center gap-1">
              {wsConnected ? (
                <>
                  <Wifi className="w-3.5 h-3.5 text-emerald-400" />
                  <span className="text-emerald-400">Synced</span>
                </>
              ) : (
                <>
                  <WifiOff className="w-3.5 h-3.5 text-amber-400" />
                  <span className="text-amber-400">Reconnecting</span>
                </>
              )}
            </span>
          </div>

          <div className="space-y-2">
            {[...liveRoom.players]
              .sort((a, b) => b.score - a.score)
              .map((p) => (
                <div
                  key={p.uid}
                  className="flex items-center justify-between rounded-xl bg-[#090E1B] border border-slate-800 p-2.5"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <img
                      src={p.avatarUrl}
                      alt={p.displayName}
                      referrerPolicy="no-referrer"
                      className="w-8 h-8 rounded-lg object-cover"
                    />
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-white truncate">
                        {p.displayName}
                      </div>
                      <div className="text-[11px] text-slate-400">
                        {p.connected
                          ? p.hasAnsweredCurrent
                            ? 'Answered'
                            : 'Thinking'
                          : 'Disconnected'}
                      </div>
                    </div>
                  </div>
                  <div className="font-mono-num text-sm font-bold text-blue-300">
                    {p.score}
                  </div>
                </div>
              ))}
          </div>
        </div>
      </div>
    );
  }

  // --- Render Room Waiting Lobby ---
  if (liveRoom) {
    const isHost = liveRoom.hostUid === profile.uid;
    const me = liveRoom.players.find((p) => p.uid === profile.uid);
    const connectedCount = liveRoom.players.filter((p) => p.connected).length;
    const allGuestsReady = liveRoom.players
      .filter((p) => p.uid !== liveRoom.hostUid && p.connected)
      .every((p) => p.isReady);

    return (
      <div className="max-w-3xl mx-auto space-y-5">
        <div className="rounded-2xl bg-[#0D1323] border border-slate-800 p-5 sm:p-6 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-800 pb-4">
            <div>
              <div className="text-xs text-slate-400">
                {liveRoom.subjectName} · {liveRoom.questionCount} Questions · {liveRoom.timePerQuestion}s/Q
              </div>
              <div className="flex items-center gap-3 mt-1">
                <h2 className="font-display text-2xl font-bold text-white">
                  Room <span className="font-mono-num text-blue-400">{liveRoom.roomCode}</span>
                </h2>
                <button
                  type="button"
                  onClick={() => void handleCopyCode(liveRoom.roomCode)}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 px-3 py-1.5 text-xs font-medium text-slate-200 cursor-pointer"
                >
                  <Copy className="w-3.5 h-3.5" />
                  {copiedCode ? 'Copied' : 'Copy Code'}
                </button>
              </div>
            </div>

            <button
              type="button"
              onClick={() => void handleLeaveRoom()}
              className="inline-flex items-center gap-2 rounded-xl border border-slate-700 hover:border-rose-500/50 px-4 py-2 text-xs font-semibold text-slate-300 hover:text-rose-300 min-h-[40px] cursor-pointer"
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
                Players ({liveRoom.players.length}/{liveRoom.maxPlayers})
              </span>
              <span>Share code {liveRoom.roomCode} to invite friends</span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {liveRoom.players.map((p) => (
                <div
                  key={p.uid}
                  className="flex items-center justify-between rounded-xl bg-[#090E1B] border border-slate-800 p-3.5"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <img
                      src={p.avatarUrl}
                      alt={p.displayName}
                      referrerPolicy="no-referrer"
                      className="w-10 h-10 rounded-lg object-cover"
                    />
                    <div className="min-w-0">
                      <div className="text-sm font-semibold text-white truncate flex items-center gap-1.5">
                        <span>{p.displayName}</span>
                        {p.uid === liveRoom.hostUid && (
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
                      p.isReady ? 'text-emerald-400' : 'text-amber-400'
                    }`}
                  >
                    {p.uid === liveRoom.hostUid ? 'Host' : p.isReady ? 'Ready' : 'Not Ready'}
                  </span>
                </div>
              ))}
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-800">
            <button
              type="button"
              onClick={() => void handleCopyCode(`Join my TECH QUIZ ARENA room with code: ${liveRoom.roomCode}`)}
              className="inline-flex items-center gap-2 rounded-xl bg-slate-800 hover:bg-slate-700 px-4 py-2.5 text-xs font-semibold text-slate-200 min-h-[44px] cursor-pointer"
            >
              <Share2 className="w-4 h-4" />
              Copy Invite Message
            </button>

            {isHost ? (
              <button
                type="button"
                disabled={connectedCount < 2 || !allGuestsReady}
                onClick={() => {
                  arenaAudio.playClick();
                  sendWs({ type: 'room:start' });
                }}
                className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-500 hover:to-indigo-500 disabled:opacity-50 px-6 py-2.5 text-sm font-semibold text-white min-h-[44px] cursor-pointer"
              >
                <Play className="w-4 h-4" />
                {connectedCount < 2
                  ? 'Waiting for 2+ Players'
                  : !allGuestsReady
                    ? 'Waiting for Ready'
                    : 'Start Match'}
              </button>
            ) : (
              <button
                type="button"
                onClick={() => {
                  arenaAudio.playClick();
                  sendWs({ type: 'room:ready', isReady: !me?.isReady });
                }}
                className={`inline-flex items-center gap-2 rounded-xl px-6 py-2.5 text-sm font-semibold min-h-[44px] cursor-pointer ${
                  me?.isReady
                    ? 'bg-emerald-600 hover:bg-emerald-500 text-white'
                    : 'bg-blue-600 hover:bg-blue-500 text-white'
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

  // --- Render Create / Join Custom Room Hub ---
  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="font-display text-2xl font-bold text-white">Custom Multiplayer</h2>
          <p className="text-sm text-slate-400">
            Create private quiz rooms or join friends in real time.
          </p>
        </div>
        <button
          type="button"
          onClick={onBack}
          className="rounded-xl border border-slate-800 hover:border-slate-700 px-4 py-2 text-xs font-semibold text-slate-300 min-h-[40px] cursor-pointer"
        >
          Back
        </button>
      </div>

      {errorMsg && (
        <div className="rounded-xl bg-rose-500/10 border border-rose-500/30 px-4 py-3 text-xs text-rose-300">
          {errorMsg}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Create Room Panel */}
        <div className="lg:col-span-7 rounded-2xl bg-[#0D1323] border border-slate-800 p-5 sm:p-6 space-y-4">
          <h3 className="font-display text-lg font-bold text-white flex items-center gap-2">
            <Plus className="w-4 h-4 text-blue-400" />
            Create Private Room
          </h3>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div>
              <label className="block text-xs text-slate-400 mb-1">Subject</label>
              <select
                value={selectedSubjectId}
                onChange={(e) => setSelectedSubjectId(e.target.value)}
                className="w-full rounded-xl bg-[#090E1B] border border-slate-800 px-3 py-2.5 text-sm text-white min-h-[44px]"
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
              <label className="block text-xs text-slate-400 mb-1">Difficulty</label>
              <select
                value={difficulty}
                onChange={(e) => setDifficulty(e.target.value as Difficulty)}
                className="w-full rounded-xl bg-[#090E1B] border border-slate-800 px-3 py-2.5 text-sm text-white min-h-[44px]"
              >
                <option value="easy">Easy</option>
                <option value="medium">Medium</option>
                <option value="hard">Hard</option>
              </select>
            </div>

            <div>
              <label className="block text-xs text-slate-400 mb-1">Questions</label>
              <select
                value={questionCount}
                onChange={(e) => setQuestionCount(Number(e.target.value))}
                className="w-full rounded-xl bg-[#090E1B] border border-slate-800 px-3 py-2.5 text-sm text-white min-h-[44px]"
              >
                <option value={5}>5 Questions</option>
                <option value={10}>10 Questions</option>
                <option value={15}>15 Questions</option>
              </select>
            </div>

            <div>
              <label className="block text-xs text-slate-400 mb-1">Timer per Question</label>
              <select
                value={timePerQuestion}
                onChange={(e) => setTimePerQuestion(Number(e.target.value))}
                className="w-full rounded-xl bg-[#090E1B] border border-slate-800 px-3 py-2.5 text-sm text-white min-h-[44px]"
              >
                <option value={10}>10 Seconds</option>
                <option value={15}>15 Seconds</option>
                <option value={20}>20 Seconds</option>
                <option value={30}>30 Seconds</option>
              </select>
            </div>

            <div className="sm:col-span-2">
              <label className="block text-xs text-slate-400 mb-1">Max Players</label>
              <select
                value={maxPlayers}
                onChange={(e) => setMaxPlayers(Number(e.target.value))}
                className="w-full rounded-xl bg-[#090E1B] border border-slate-800 px-3 py-2.5 text-sm text-white min-h-[44px]"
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
            onClick={() => void handleCreateRoom()}
            className="w-full min-h-[48px] rounded-xl bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-500 hover:to-indigo-500 text-sm font-semibold text-white cursor-pointer"
          >
            Create Room &amp; Get Code
          </button>
        </div>

        {/* Join by Code + Open Rooms */}
        <div className="lg:col-span-5 space-y-5">
          <div className="rounded-2xl bg-[#0D1323] border border-slate-800 p-5 space-y-3">
            <h3 className="font-display text-lg font-bold text-white">Join Room by Code</h3>
            <div className="flex gap-2">
              <input
                type="text"
                maxLength={6}
                value={joinCode}
                onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
                placeholder="ABC123"
                className="flex-1 rounded-xl bg-[#090E1B] border border-slate-800 px-4 py-2.5 font-mono-num text-sm uppercase tracking-widest text-white min-h-[46px]"
              />
              <button
                type="button"
                onClick={() => void handleJoinRoom(joinCode)}
                className="rounded-xl bg-blue-600 hover:bg-blue-500 px-5 text-sm font-semibold text-white min-h-[46px] cursor-pointer"
              >
                Join
              </button>
            </div>
          </div>

          <div className="rounded-2xl bg-[#0D1323] border border-slate-800 p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-base font-bold text-white flex items-center gap-2">
                <Users className="w-4 h-4 text-violet-400" />
                Open Waiting Rooms
              </h3>
              <span className="font-mono-num text-xs text-slate-400">
                {openRooms.length}
              </span>
            </div>
            {openRooms.length === 0 ? (
              <p className="text-xs text-slate-400">
                No public waiting rooms yet. Create one and share the 6-character code.
              </p>
            ) : (
              <div className="space-y-2 max-h-60 overflow-y-auto">
                {openRooms.map((r) => (
                  <div
                    key={r.id}
                    className="flex items-center justify-between rounded-xl bg-[#090E1B] border border-slate-800 p-3"
                  >
                    <div className="min-w-0">
                      <div className="text-sm font-semibold text-white truncate">
                        {r.hostName}&apos;s Room ({r.roomCode})
                      </div>
                      <div className="text-xs text-slate-400">
                        {r.subjectName} · {r.questionCount}Q · {r.difficulty}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => void handleJoinRoom(r.roomCode)}
                      className="rounded-lg bg-slate-800 hover:bg-slate-700 px-3 py-2 text-xs font-semibold text-blue-300 shrink-0 cursor-pointer"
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
