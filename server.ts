import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import dotenv from 'dotenv';
import express, { type Request, type Response } from 'express';
import { getApp, getApps, initializeApp } from 'firebase-admin/app';
import { getAuth, type DecodedIdToken } from 'firebase-admin/auth';
import { WebSocket, WebSocketServer } from 'ws';

dotenv.config();

const PORT = 3000;
const ADMIN_EMAIL = (process.env.ADMIN_EMAIL || 'hiranyaudakara2@gmail.com').toLowerCase().trim();
const SIGNING_SECRET = process.env.MATCH_SIGNING_SECRET || crypto.randomBytes(32).toString('hex');

interface FirebaseAppletConfig {
  projectId?: string;
}

function loadFirebaseProjectId(): string | undefined {
  try {
    const configPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
    if (fs.existsSync(configPath)) {
      const parsed = JSON.parse(fs.readFileSync(configPath, 'utf8')) as FirebaseAppletConfig;
      if (parsed.projectId && parsed.projectId !== 'remixed-project-id') {
        return parsed.projectId;
      }
    }
  } catch (err) {
    console.error('Failed to read firebase-applet-config.json:', err);
  }
  return undefined;
}

const projectId = loadFirebaseProjectId();
const adminApp = getApps().length
  ? getApp()
  : initializeApp(projectId ? { projectId } : {});
const adminAuth = getAuth(adminApp);

async function verifyBearerToken(authHeader?: string): Promise<DecodedIdToken | null> {
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return null;
  }
  const token = authHeader.slice(7).trim();
  if (!token) return null;
  try {
    return await adminAuth.verifyIdToken(token);
  } catch {
    return null;
  }
}

function isVerifiedAdmin(decoded: DecodedIdToken | null): boolean {
  if (!decoded) return false;
  return decoded.email_verified === true && (decoded.email || '').toLowerCase() === ADMIN_EMAIL;
}

function signPayload(data: string): string {
  return crypto.createHmac('sha256', SIGNING_SECRET).update(data).digest('hex');
}

function encryptToken(obj: unknown): string {
  const json = JSON.stringify(obj);
  const b64 = Buffer.from(json, 'utf8').toString('base64url');
  const sig = signPayload(b64);
  return `${b64}.${sig}`;
}

function verifyEncryptedToken<T>(token: string): T | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [b64, sig] = parts;
  const expectedSig = signPayload(b64);
  const sigBuf = Buffer.from(sig, 'utf8');
  const expBuf = Buffer.from(expectedSig, 'utf8');
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }
  try {
    return JSON.parse(Buffer.from(b64, 'base64url').toString('utf8')) as T;
  } catch {
    return null;
  }
}

// Track used match tokens to prevent duplicate submissions
const usedMatchTokens = new Map<string, number>();
setInterval(() => {
  const cutoff = Date.now() - 1000 * 60 * 60 * 3;
  for (const [id, ts] of usedMatchTokens.entries()) {
    if (ts < cutoff) usedMatchTokens.delete(id);
  }
}, 1000 * 60 * 15);

interface StartMatchQuestion {
  id: string;
  correctIndex: number;
  xpValue: number;
}

interface SignedMatchSession {
  matchId: string;
  uid: string;
  mode: 'normal' | 'ranked' | 'event';
  difficulty: 'easy' | 'medium' | 'hard';
  questions: StartMatchQuestion[];
  startedAt: number;
  expiresAt: number;
}

// --- WebSocket Multiplayer Types ---
interface RoomQuestion {
  id: string;
  questionText: string;
  imageUrl: string;
  options: string[];
  correctIndex: number;
  explanation: string;
  xpValue: number;
}

interface RoomPlayerState {
  uid: string;
  displayName: string;
  playerId: string;
  avatarUrl: string;
  isReady: boolean;
  score: number;
  correctCount: number;
  answeredQuestions: Record<number, { selectedIndex: number; isCorrect: boolean; points: number }>;
  connected: boolean;
  ws: WebSocket | null;
}

interface LiveCustomRoom {
  roomId: string;
  roomCode: string;
  hostUid: string;
  subjectId: string;
  subjectName: string;
  difficulty: 'easy' | 'medium' | 'hard';
  questionCount: number;
  timePerQuestion: number;
  maxPlayers: number;
  status: 'waiting' | 'in_progress' | 'finished';
  questions: RoomQuestion[];
  currentQuestionIndex: number;
  questionEndsAt: number;
  players: Map<string, RoomPlayerState>;
  timerHandle: NodeJS.Timeout | null;
}

const liveRooms = new Map<string, LiveCustomRoom>();

function sanitizeRoomForClient(room: LiveCustomRoom) {
  const players = Array.from(room.players.values()).map((p) => ({
    uid: p.uid,
    displayName: p.displayName,
    playerId: p.playerId,
    avatarUrl: p.avatarUrl,
    isReady: p.isReady,
    score: p.score,
    correctCount: p.correctCount,
    connected: p.connected,
    hasAnsweredCurrent: Boolean(p.answeredQuestions[room.currentQuestionIndex]),
  }));

  const currentQ =
    room.status === 'in_progress' && room.questions[room.currentQuestionIndex]
      ? {
          index: room.currentQuestionIndex,
          total: room.questions.length,
          id: room.questions[room.currentQuestionIndex].id,
          questionText: room.questions[room.currentQuestionIndex].questionText,
          imageUrl: room.questions[room.currentQuestionIndex].imageUrl,
          options: room.questions[room.currentQuestionIndex].options,
          endsAt: room.questionEndsAt,
          serverNow: Date.now(),
        }
      : null;

  return {
    roomId: room.roomId,
    roomCode: room.roomCode,
    hostUid: room.hostUid,
    subjectId: room.subjectId,
    subjectName: room.subjectName,
    difficulty: room.difficulty,
    questionCount: room.questionCount,
    timePerQuestion: room.timePerQuestion,
    maxPlayers: room.maxPlayers,
    status: room.status,
    players,
    currentQuestion: currentQ,
  };
}

function broadcastToRoom(room: LiveCustomRoom, eventType: string, extraPayload: Record<string, unknown> = {}) {
  const payload = JSON.stringify({
    type: eventType,
    room: sanitizeRoomForClient(room),
    ...extraPayload,
  });
  for (const player of room.players.values()) {
    if (player.ws && player.ws.readyState === WebSocket.OPEN) {
      player.ws.send(payload);
    }
  }
}

function advanceRoomQuestion(room: LiveCustomRoom) {
  if (room.timerHandle) {
    clearTimeout(room.timerHandle);
    room.timerHandle = null;
  }

  const completedQ = room.questions[room.currentQuestionIndex];
  if (completedQ) {
    broadcastToRoom(room, 'room:question_reveal', {
      revealedIndex: room.currentQuestionIndex,
      correctIndex: completedQ.correctIndex,
      explanation: completedQ.explanation,
    });
  }

  const nextIndex = room.currentQuestionIndex + 1;
  if (nextIndex >= room.questions.length) {
    room.status = 'finished';
    const sorted = Array.from(room.players.values())
      .map((p) => ({
        uid: p.uid,
        displayName: p.displayName,
        playerId: p.playerId,
        avatarUrl: p.avatarUrl,
        score: p.score,
        correctCount: p.correctCount,
      }))
      .sort((a, b) => b.score - a.score || b.correctCount - a.correctCount);

    const winner = sorted[0] || null;
    const matchSignature = signPayload(`custom:${room.roomId}:${winner?.uid || 'none'}:${Date.now()}`);
    broadcastToRoom(room, 'room:finished', {
      results: sorted,
      winner,
      verificationSignature: matchSignature,
    });
    return;
  }

  room.timerHandle = setTimeout(() => {
    if (room.status !== 'in_progress') return;
    room.currentQuestionIndex = nextIndex;
    room.questionEndsAt = Date.now() + room.timePerQuestion * 1000;
    broadcastToRoom(room, 'room:question');
    room.timerHandle = setTimeout(() => {
      advanceRoomQuestion(room);
    }, room.timePerQuestion * 1000);
  }, 2200);
}

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '8mb' }));

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({ ok: true, serverTime: Date.now() });
  });

  app.get('/api/time', (_req: Request, res: Response) => {
    const now = new Date();
    const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
    const dayNum = d.getUTCDay() || 7;
    d.setUTCDate(d.getUTCDate() + 4 - dayNum);
    const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
    const weekNo = Math.ceil(((d.getTime() - yearStart.getTime()) / 86400000 + 1) / 7);
    const weeklyResetKey = `${d.getUTCFullYear()}-W${String(weekNo).padStart(2, '0')}`;

    const nextMonday = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
    const daysUntilMonday = 8 - (nextMonday.getUTCDay() || 7);
    nextMonday.setUTCDate(nextMonday.getUTCDate() + daysUntilMonday);

    res.setHeader('Cache-Control', 'no-store');
    res.json({
      serverNowMs: now.getTime(),
      weeklyResetKey,
      nextWeeklyResetAt: nextMonday.getTime(),
    });
  });

  app.get('/api/auth/admin-status', async (req: Request, res: Response) => {
    const decoded = await verifyBearerToken(req.headers.authorization);
    if (!decoded) {
      res.status(401).json({ isAdmin: false, error: 'Unauthorized' });
      return;
    }
    res.json({
      isAdmin: isVerifiedAdmin(decoded),
      email: decoded.email || null,
    });
  });

  app.post('/api/admin/upload-image', async (req: Request, res: Response) => {
    const decoded = await verifyBearerToken(req.headers.authorization);
    if (!isVerifiedAdmin(decoded)) {
      res.status(403).json({ error: 'Admin verification required' });
      return;
    }

    const apiKey = process.env.IMGBB_API_KEY?.trim();
    if (!apiKey) {
      res.status(400).json({
        error: 'IMGBB_API_KEY is not configured on the server. Add IMGBB_API_KEY in AI Studio Secrets.',
      });
      return;
    }

    const { imageBase64, name } = req.body as { imageBase64?: unknown; name?: unknown };
    if (typeof imageBase64 !== 'string' || imageBase64.length < 20 || imageBase64.length > 7_000_000) {
      res.status(400).json({ error: 'Invalid or oversized image payload (max 5MB).' });
      return;
    }

    const cleanBase64 = imageBase64.replace(/^data:image\/[a-zA-Z+]+;base64,/, '');
    if (!/^[A-Za-z0-9+/=]+$/.test(cleanBase64)) {
      res.status(400).json({ error: 'Image must be valid base64 encoded data.' });
      return;
    }

    try {
      const form = new URLSearchParams();
      form.append('key', apiKey);
      form.append('image', cleanBase64);
      if (typeof name === 'string' && name.trim()) {
        form.append('name', name.trim().slice(0, 60));
      }

      const imgbbRes = await fetch('https://api.imgbb.com/1/upload', {
        method: 'POST',
        body: form,
      });
      const json = (await imgbbRes.json()) as {
        success?: boolean;
        data?: { url?: string; display_url?: string; delete_url?: string; width?: number; height?: number };
        error?: { message?: string };
      };

      if (!imgbbRes.ok || !json.success || !json.data?.url) {
        res.status(502).json({ error: json.error?.message || 'ImgBB upload failed.' });
        return;
      }

      res.json({
        url: json.data.display_url || json.data.url,
        deleteUrl: json.data.delete_url || '',
        width: json.data.width || 0,
        height: json.data.height || 0,
      });
    } catch (err) {
      console.error('ImgBB upload error:', err);
      res.status(500).json({ error: 'Failed to reach ImgBB image service.' });
    }
  });

  app.post('/api/matches/start', async (req: Request, res: Response) => {
    const decoded = await verifyBearerToken(req.headers.authorization);
    if (!decoded || !decoded.email_verified) {
      res.status(401).json({ error: 'Verified sign-in required.' });
      return;
    }

    const body = req.body as {
      mode?: unknown;
      difficulty?: unknown;
      questions?: unknown;
    };

    const mode = body.mode;
    const difficulty = body.difficulty;
    if (mode !== 'normal' && mode !== 'ranked' && mode !== 'event') {
      res.status(400).json({ error: 'Invalid match mode.' });
      return;
    }
    if (difficulty !== 'easy' && difficulty !== 'medium' && difficulty !== 'hard') {
      res.status(400).json({ error: 'Invalid difficulty.' });
      return;
    }
    if (!Array.isArray(body.questions) || body.questions.length < 1 || body.questions.length > 25) {
      res.status(400).json({ error: 'Invalid question set.' });
      return;
    }

    const sanitizedQuestions: StartMatchQuestion[] = [];
    for (const q of body.questions) {
      if (
        !q ||
        typeof q !== 'object' ||
        typeof (q as StartMatchQuestion).id !== 'string' ||
        typeof (q as StartMatchQuestion).correctIndex !== 'number' ||
        (q as StartMatchQuestion).correctIndex < 0 ||
        (q as StartMatchQuestion).correctIndex > 3
      ) {
        res.status(400).json({ error: 'Malformed question entry.' });
        return;
      }
      const rawXp = Number((q as StartMatchQuestion).xpValue) || 15;
      sanitizedQuestions.push({
        id: (q as StartMatchQuestion).id.slice(0, 128),
        correctIndex: (q as StartMatchQuestion).correctIndex,
        xpValue: Math.min(100, Math.max(5, rawXp)),
      });
    }

    const matchId = crypto.randomUUID();
    const now = Date.now();
    const session: SignedMatchSession = {
      matchId,
      uid: decoded.uid,
      mode,
      difficulty,
      questions: sanitizedQuestions,
      startedAt: now,
      expiresAt: now + 1000 * 60 * 45,
    };

    res.json({
      matchId,
      matchToken: encryptToken(session),
      startedAt: now,
    });
  });

  app.post('/api/matches/validate', async (req: Request, res: Response) => {
    const decoded = await verifyBearerToken(req.headers.authorization);
    if (!decoded || !decoded.email_verified) {
      res.status(401).json({ error: 'Verified sign-in required.' });
      return;
    }

    const { matchToken, answers, timeSpentSec, isDailyChallenge } = req.body as {
      matchToken?: unknown;
      answers?: unknown;
      timeSpentSec?: unknown;
      isDailyChallenge?: unknown;
    };

    if (typeof matchToken !== 'string' || !Array.isArray(answers)) {
      res.status(400).json({ error: 'Invalid match validation payload.' });
      return;
    }

    const session = verifyEncryptedToken<SignedMatchSession>(matchToken);
    if (!session) {
      res.status(400).json({ error: 'Invalid or tampered match token.' });
      return;
    }
    if (session.uid !== decoded.uid) {
      res.status(403).json({ error: 'Match token belongs to another player.' });
      return;
    }
    if (Date.now() > session.expiresAt) {
      res.status(400).json({ error: 'Match session expired.' });
      return;
    }
    if (usedMatchTokens.has(session.matchId)) {
      res.status(409).json({ error: 'Duplicate match submission rejected.' });
      return;
    }

    usedMatchTokens.set(session.matchId, Date.now());

    const totalQuestions = session.questions.length;
    let score = 0;
    let baseQuestionXp = 0;

    for (let i = 0; i < totalQuestions; i++) {
      const selected = Number(answers[i]);
      if (Number.isInteger(selected) && selected === session.questions[i].correctIndex) {
        score += 1;
        baseQuestionXp += session.questions[i].xpValue;
      }
    }

    const accuracy = Math.round((score / totalQuestions) * 100);
    const diffMult = session.difficulty === 'hard' ? 1.5 : session.difficulty === 'medium' ? 1.2 : 1.0;
    const completionBonus = 25;
    const accuracyBonus = accuracy >= 80 ? 30 : accuracy >= 50 ? 15 : 0;
    const dailyBonus = isDailyChallenge === true && score >= Math.ceil(totalQuestions * 0.5) ? 40 : 0;

    let xpEarned = Math.round(baseQuestionXp * diffMult + completionBonus + accuracyBonus + dailyBonus);
    xpEarned = Math.min(session.mode === 'event' ? 600 : 500, Math.max(10, xpEarned));

    let rankPointsEarned = 0;
    if (session.mode === 'ranked') {
      const safeTime = Math.max(1, Math.min(3600, Number(timeSpentSec) || 60));
      const speedBonus = safeTime < totalQuestions * 10 ? 20 : 10;
      rankPointsEarned = Math.min(150, score * 11 + speedBonus);
    }

    const verificationSignature = signPayload(
      `${decoded.uid}:${session.matchId}:${score}:${xpEarned}:${rankPointsEarned}`
    );

    res.json({
      matchId: session.matchId,
      score,
      totalQuestions,
      accuracy,
      xpEarned,
      rankPointsEarned,
      timeSpentSec: Math.max(1, Math.min(3600, Math.round(Number(timeSpentSec) || 1))),
      serverVerified: true,
      verificationSignature,
    });
  });

  const httpServer = http.createServer(app);

  // Vite middleware in dev, static dist in production
  const isProd = process.env.NODE_ENV === 'production';
  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
        watch: null,
        allowedHosts: true,
        ws: {
          server: httpServer,
          path: '/vite-ws',
        },
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  const wss = new WebSocketServer({ noServer: true });
  httpServer.on('upgrade', (request, socket, head) => {
    try {
      const parsedUrl = new URL(request.url || '/', 'http://localhost');
      if (parsedUrl.pathname === '/ws') {
        wss.handleUpgrade(request, socket, head, (ws) => {
          wss.emit('connection', ws, request);
        });
      }
    } catch {
      socket.destroy();
    }
  });

  wss.on('connection', (ws: WebSocket) => {
    let authedUser: DecodedIdToken | null = null;
    let joinedRoomCode: string | null = null;

    ws.on('message', async (raw) => {
      let msg: Record<string, unknown>;
      try {
        msg = JSON.parse(raw.toString()) as Record<string, unknown>;
      } catch {
        return;
      }

      const type = msg.type;
      if (type === 'auth') {
        const token = typeof msg.token === 'string' ? msg.token : '';
        try {
          const decoded = await adminAuth.verifyIdToken(token);
          if (!decoded.email_verified) {
            ws.send(JSON.stringify({ type: 'error', message: 'Email verification required.' }));
            return;
          }
          authedUser = decoded;
          ws.send(JSON.stringify({ type: 'auth:ok', uid: decoded.uid }));
        } catch {
          ws.send(JSON.stringify({ type: 'error', message: 'Invalid auth token.' }));
        }
        return;
      }

      if (!authedUser) {
        ws.send(JSON.stringify({ type: 'error', message: 'Authenticate first.' }));
        return;
      }

      const uid = authedUser.uid;

      if (type === 'room:create') {
        const roomCode = String(msg.roomCode || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);
        const roomId = String(msg.roomId || roomCode).slice(0, 128);
        const questionsRaw = Array.isArray(msg.questions) ? msg.questions : [];
        if (roomCode.length !== 6 || questionsRaw.length < 1) {
          ws.send(JSON.stringify({ type: 'error', message: 'Invalid room configuration.' }));
          return;
        }

        const questions: RoomQuestion[] = questionsRaw.slice(0, 20).map((q: unknown) => {
          const item = q as Record<string, unknown>;
          return {
            id: String(item.id || ''),
            questionText: String(item.questionText || ''),
            imageUrl: String(item.imageUrl || ''),
            options: Array.isArray(item.options) ? item.options.slice(0, 4).map(String) : ['A', 'B', 'C', 'D'],
            correctIndex: Math.min(3, Math.max(0, Number(item.correctIndex) || 0)),
            explanation: String(item.explanation || ''),
            xpValue: Math.min(100, Math.max(5, Number(item.xpValue) || 15)),
          };
        });

        const hostPlayer: RoomPlayerState = {
          uid,
          displayName: String(msg.displayName || 'Host').slice(0, 40),
          playerId: String(msg.playerId || '00000').slice(0, 5),
          avatarUrl: String(msg.avatarUrl || ''),
          isReady: true,
          score: 0,
          correctCount: 0,
          answeredQuestions: {},
          connected: true,
          ws,
        };

        const room: LiveCustomRoom = {
          roomId,
          roomCode,
          hostUid: uid,
          subjectId: String(msg.subjectId || ''),
          subjectName: String(msg.subjectName || 'Tech Mix').slice(0, 60),
          difficulty:
            msg.difficulty === 'hard' || msg.difficulty === 'medium' ? msg.difficulty : 'easy',
          questionCount: questions.length,
          timePerQuestion: Math.min(60, Math.max(5, Number(msg.timePerQuestion) || 15)),
          maxPlayers: Math.min(12, Math.max(2, Number(msg.maxPlayers) || 8)),
          status: 'waiting',
          questions,
          currentQuestionIndex: 0,
          questionEndsAt: 0,
          players: new Map([[uid, hostPlayer]]),
          timerHandle: null,
        };

        liveRooms.set(roomCode, room);
        joinedRoomCode = roomCode;
        broadcastToRoom(room, 'room:state');
        return;
      }

      if (type === 'room:join') {
        const roomCode = String(msg.roomCode || '').toUpperCase().trim();
        const room = liveRooms.get(roomCode);
        if (!room) {
          ws.send(JSON.stringify({ type: 'error', message: 'Live room not found or expired.' }));
          return;
        }

        const existingPlayer = room.players.get(uid);
        if (existingPlayer) {
          existingPlayer.connected = true;
          existingPlayer.ws = ws;
          joinedRoomCode = roomCode;
          broadcastToRoom(room, 'room:state');
          return;
        }

        if (room.status !== 'waiting') {
          ws.send(JSON.stringify({ type: 'error', message: 'Match already in progress.' }));
          return;
        }
        if (room.players.size >= room.maxPlayers) {
          ws.send(JSON.stringify({ type: 'error', message: 'Room is full.' }));
          return;
        }

        room.players.set(uid, {
          uid,
          displayName: String(msg.displayName || 'Player').slice(0, 40),
          playerId: String(msg.playerId || '00000').slice(0, 5),
          avatarUrl: String(msg.avatarUrl || ''),
          isReady: false,
          score: 0,
          correctCount: 0,
          answeredQuestions: {},
          connected: true,
          ws,
        });
        joinedRoomCode = roomCode;
        broadcastToRoom(room, 'room:state');
        return;
      }

      if (!joinedRoomCode) return;
      const room = liveRooms.get(joinedRoomCode);
      if (!room) return;
      const player = room.players.get(uid);
      if (!player) return;

      if (type === 'room:ready') {
        if (room.status !== 'waiting') return;
        player.isReady = Boolean(msg.isReady);
        broadcastToRoom(room, 'room:state');
        return;
      }

      if (type === 'room:start') {
        if (room.hostUid !== uid || room.status !== 'waiting') return;
        const connectedPlayers = Array.from(room.players.values()).filter((p) => p.connected);
        if (connectedPlayers.length < 2) {
          ws.send(JSON.stringify({ type: 'error', message: 'At least 2 connected players are required.' }));
          return;
        }
        const notReady = connectedPlayers.filter((p) => p.uid !== room.hostUid && !p.isReady);
        if (notReady.length > 0) {
          ws.send(JSON.stringify({ type: 'error', message: 'All players must be Ready before starting.' }));
          return;
        }

        room.status = 'in_progress';
        room.currentQuestionIndex = 0;
        room.questionEndsAt = Date.now() + room.timePerQuestion * 1000;
        broadcastToRoom(room, 'room:question');
        room.timerHandle = setTimeout(() => {
          advanceRoomQuestion(room);
        }, room.timePerQuestion * 1000);
        return;
      }

      if (type === 'room:answer') {
        if (room.status !== 'in_progress') return;
        const qIndex = Number(msg.questionIndex);
        const selectedIndex = Number(msg.selectedIndex);
        if (qIndex !== room.currentQuestionIndex) return;
        if (player.answeredQuestions[qIndex]) return; // Prevent duplicate answers
        if (!Number.isInteger(selectedIndex) || selectedIndex < 0 || selectedIndex > 3) return;

        const q = room.questions[qIndex];
        if (!q) return;

        const isCorrect = selectedIndex === q.correctIndex;
        const remainingMs = Math.max(0, room.questionEndsAt - Date.now());
        const speedBonus = isCorrect ? Math.round((remainingMs / (room.timePerQuestion * 1000)) * 50) : 0;
        const points = isCorrect ? 100 + speedBonus : 0;

        player.answeredQuestions[qIndex] = { selectedIndex, isCorrect, points };
        player.score += points;
        if (isCorrect) player.correctCount += 1;

        ws.send(
          JSON.stringify({
            type: 'room:answer_ack',
            questionIndex: qIndex,
            isCorrect,
            correctIndex: q.correctIndex,
            pointsAwarded: points,
            explanation: q.explanation,
          })
        );
        broadcastToRoom(room, 'room:state');

        const activePlayers = Array.from(room.players.values()).filter((p) => p.connected);
        const allAnswered = activePlayers.length > 0 && activePlayers.every((p) => Boolean(p.answeredQuestions[qIndex]));
        if (allAnswered) {
          advanceRoomQuestion(room);
        }
        return;
      }

      if (type === 'room:leave') {
        if (room.status === 'waiting') {
          room.players.delete(uid);
          if (room.players.size === 0) {
            if (room.timerHandle) clearTimeout(room.timerHandle);
            liveRooms.delete(room.roomCode);
          } else {
            if (room.hostUid === uid) {
              const nextHost = room.players.values().next().value;
              if (nextHost) {
                room.hostUid = nextHost.uid;
                nextHost.isReady = true;
              }
            }
            broadcastToRoom(room, 'room:state');
          }
        } else {
          player.connected = false;
          player.ws = null;
          broadcastToRoom(room, 'room:state');
        }
        joinedRoomCode = null;
      }
    });

    ws.on('close', () => {
      if (!joinedRoomCode || !authedUser) return;
      const room = liveRooms.get(joinedRoomCode);
      if (!room) return;
      const player = room.players.get(authedUser.uid);
      if (!player) return;

      player.connected = false;
      player.ws = null;
      if (room.status === 'waiting') {
        // Keep brief grace or mark disconnected so refresh reconnects cleanly
        broadcastToRoom(room, 'room:state');
      } else {
        broadcastToRoom(room, 'room:state');
      }
    });
  });

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`TECH QUIZ ARENA server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Fatal server startup error:', err);
  process.exit(1);
});
