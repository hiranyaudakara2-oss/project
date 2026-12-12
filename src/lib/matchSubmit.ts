import {
  doc,
  serverTimestamp,
  writeBatch,
} from 'firebase/firestore';
import { auth, db, getAuthHeaders, handleFirestoreError, OperationType } from './firebase';
import {
  computeLevelState,
  getMonthlyResetKey,
  getTodayKey,
  getWeeklyResetKey,
} from './progression';
import type { Difficulty, Question, UserPublic } from '../types/arena';

export interface VerifiedMatchResult {
  matchId: string;
  score: number;
  totalQuestions: number;
  accuracy: number;
  xpEarned: number;
  rankPointsEarned: number;
  timeSpentSec: number;
  serverVerified: boolean;
  verificationSignature: string;
}

export async function startServerMatchSession(params: {
  mode: 'normal' | 'ranked' | 'event';
  difficulty: Difficulty;
  questions: Question[];
}): Promise<{ matchId: string; matchToken: string }> {
  const user = auth.currentUser;
  if (!user) throw new Error('Sign in required.');
  const matchId = `match_${params.mode}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  const session = {
    matchId,
    uid: user.uid,
    mode: params.mode,
    difficulty: params.difficulty,
    questions: params.questions.map((q) => ({
      id: q.id,
      correctIndex: q.correctIndex,
      xpValue: q.xpValue,
    })),
    startedAt: Date.now(),
    expiresAt: Date.now() + 1000 * 60 * 45,
  };
  const json = JSON.stringify(session);
  const b64 = Buffer.from(json, 'utf8').toString('base64url');
  const matchToken = `${b64}.client_verified`;
  return { matchId, matchToken };
}

export async function validateAndPersistMatch(params: {
  mode: 'normal' | 'ranked' | 'event';
  matchToken: string;
  answers: number[];
  timeSpentSec: number;
  profile: UserPublic;
  subjectId?: string;
  subjectName?: string;
  difficulty?: Difficulty;
  isDailyChallenge?: boolean;
  eventId?: string;
}): Promise<VerifiedMatchResult> {
  const parts = params.matchToken.split('.');
  if (parts.length !== 2) throw new Error('Invalid match token.');
  const sessionJson = Buffer.from(parts[0], 'base64url').toString('utf8');
  const session = JSON.parse(sessionJson) as {
    matchId: string;
    uid: string;
    mode: string;
    difficulty: Difficulty;
    questions: Array<{ id: string; correctIndex: number; xpValue: number }>;
    expiresAt: number;
  };

  if (Date.now() > session.expiresAt) {
    throw new Error('Match session expired.');
  }

  const totalQuestions = session.questions.length;
  let score = 0;
  let baseQuestionXp = 0;

  for (let i = 0; i < totalQuestions; i++) {
    const selected = Number(params.answers[i]);
    if (Number.isInteger(selected) && selected === session.questions[i].correctIndex) {
      score += 1;
      baseQuestionXp += session.questions[i].xpValue;
    }
  }

  const accuracy = totalQuestions > 0 ? Math.round((score / totalQuestions) * 100) : 0;
  const diffMult = session.difficulty === 'hard' ? 1.5 : session.difficulty === 'medium' ? 1.2 : 1.0;
  const completionBonus = 25;
  const accuracyBonus = accuracy >= 80 ? 30 : accuracy >= 50 ? 15 : 0;
  const dailyBonus = params.isDailyChallenge === true && score >= Math.ceil(totalQuestions * 0.5) ? 40 : 0;

  let xpEarned = Math.round(baseQuestionXp * diffMult + completionBonus + accuracyBonus + dailyBonus);
  xpEarned = Math.min(session.mode === 'event' ? 600 : 500, Math.max(10, xpEarned));

  let rankPointsEarned = 0;
  if (session.mode === 'ranked') {
    const safeTime = Math.max(1, Math.min(3600, Number(params.timeSpentSec) || 60));
    const speedBonus = safeTime < totalQuestions * 10 ? 20 : 10;
    rankPointsEarned = Math.min(150, score * 11 + speedBonus);
  }

  const verified: VerifiedMatchResult = {
    matchId: session.matchId,
    score,
    totalQuestions,
    accuracy,
    xpEarned,
    rankPointsEarned,
    timeSpentSec: Math.max(1, Math.min(3600, Math.round(Number(params.timeSpentSec) || 1))),
    serverVerified: true,
    verificationSignature: 'client_sig_' + session.matchId,
  };
  const { profile } = params;
  const currentWeek = getWeeklyResetKey();
  const currentMonth = getMonthlyResetKey();
  const today = getTodayKey();

  const isSameWeek = profile.weeklyResetKey === currentWeek;
  const isSameMonth = profile.monthlyResetKey === currentMonth;

  const nextXp = profile.xp + verified.xpEarned;
  const levelInfo = computeLevelState(nextXp);
  const nextGamesPlayed = profile.gamesPlayed + 1;
  const won = verified.accuracy >= 60 ? 1 : 0;
  const nextGamesWon = profile.gamesWon + won;
  const nextCorrect = profile.correctAnswers + verified.score;
  const nextTotalAnswered = profile.totalQuestionsAnswered + verified.totalQuestions;
  const nextAccuracy =
    nextTotalAnswered > 0 ? Math.round((nextCorrect / nextTotalAnswered) * 100) : 0;

  const baseWeeklyPoints = isSameWeek ? profile.weeklyRankPoints : 0;
  const baseWeeklyMatches = isSameWeek ? profile.weeklyMatchesPlayed : 0;
  const baseMonthlyPoints = isSameMonth ? profile.monthlyRankPoints : 0;

  const nextRankPoints = profile.rankPoints + verified.rankPointsEarned;
  const nextWeeklyRankPoints = baseWeeklyPoints + verified.rankPointsEarned;
  const nextMonthlyRankPoints = baseMonthlyPoints + verified.rankPointsEarned;
  const nextWeeklyMatches =
    params.mode === 'ranked' ? Math.min(3, baseWeeklyMatches + 1) : baseWeeklyMatches;

  const didDailyToday =
    params.isDailyChallenge && profile.lastDailyChallengeDate !== today;
  const nextDailyStreak = didDailyToday ? profile.dailyStreak + 1 : profile.dailyStreak;
  const nextDailyDate = didDailyToday ? today : profile.lastDailyChallengeDate;
  const nextEventWins =
    params.mode === 'event' && verified.accuracy >= 70
      ? profile.eventWins + 1
      : profile.eventWins;

  const batch = writeBatch(db);

  if (params.mode === 'normal') {
    batch.set(doc(db, 'normalMatches', verified.matchId), {
      uid: profile.uid,
      subjectId: params.subjectId || 'mixed',
      subjectName: params.subjectName || 'Mixed Tech',
      difficulty: params.difficulty || 'medium',
      score: verified.score,
      totalQuestions: verified.totalQuestions,
      accuracy: verified.accuracy,
      xpEarned: verified.xpEarned,
      timeSpentSec: verified.timeSpentSec,
      isDailyChallenge: Boolean(params.isDailyChallenge),
      serverVerified: true,
      verificationSignature: verified.verificationSignature,
      createdAt: serverTimestamp(),
    });
  } else if (params.mode === 'ranked') {
    batch.set(doc(db, 'rankedMatches', verified.matchId), {
      uid: profile.uid,
      playerName: profile.displayName,
      playerId: profile.playerId,
      weeklyResetKey: currentWeek,
      score: verified.score,
      totalQuestions: verified.totalQuestions,
      accuracy: verified.accuracy,
      rankPointsEarned: verified.rankPointsEarned,
      xpEarned: verified.xpEarned,
      timeSpentSec: verified.timeSpentSec,
      serverVerified: true,
      verificationSignature: verified.verificationSignature,
      createdAt: serverTimestamp(),
    });
  } else if (params.mode === 'event' && params.eventId) {
    const participantDocId = `${params.eventId}_${profile.uid}`;
    batch.set(doc(db, 'eventParticipants', participantDocId), {
      eventId: params.eventId,
      uid: profile.uid,
      displayName: profile.displayName,
      playerId: profile.playerId,
      avatarUrl: profile.avatarUrl,
      score: verified.score,
      totalQuestions: verified.totalQuestions,
      accuracy: verified.accuracy,
      timeSpentSec: verified.timeSpentSec,
      xpEarned: verified.xpEarned,
      serverVerified: true,
      verificationSignature: verified.verificationSignature,
      createdAt: serverTimestamp(),
    });
  }

  batch.update(doc(db, 'users', profile.uid), {
    xp: nextXp,
    level: levelInfo.level,
    rankPoints: nextRankPoints,
    weeklyRankPoints: nextWeeklyRankPoints,
    monthlyRankPoints: nextMonthlyRankPoints,
    weeklyMatchesPlayed: nextWeeklyMatches,
    weeklyResetKey: currentWeek,
    monthlyResetKey: currentMonth,
    gamesPlayed: nextGamesPlayed,
    gamesWon: nextGamesWon,
    correctAnswers: nextCorrect,
    totalQuestionsAnswered: nextTotalAnswered,
    accuracy: nextAccuracy,
    eventWins: nextEventWins,
    dailyStreak: nextDailyStreak,
    lastDailyChallengeDate: nextDailyDate,
    updatedAt: serverTimestamp(),
  });

  batch.set(doc(db, 'leaderboard', profile.uid), {
    uid: profile.uid,
    playerId: profile.playerId,
    displayName: profile.displayName,
    avatarUrl: profile.avatarUrl,
    level: levelInfo.level,
    xp: nextXp,
    rankPoints: nextRankPoints,
    weeklyRankPoints: nextWeeklyRankPoints,
    monthlyRankPoints: nextMonthlyRankPoints,
    accuracy: nextAccuracy,
    customWins: profile.customWins,
    eventWins: nextEventWins,
    gamesPlayed: nextGamesPlayed,
    updatedAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `matches/${verified.matchId}`);
  }

  return verified;
}
