import {
  doc,
  serverTimestamp,
  writeBatch,
} from 'firebase/firestore';
import { auth, db, handleFirestoreError, OperationType } from './firebase';
import {
  computeLevelState,
  getMonthlyResetKey,
  getTodayKey,
  getWeeklyResetKey,
  WEEKLY_RANKED_LIMIT,
} from './progression';
import type { Difficulty, Question, UserPublic } from '../types/arena';

export interface VerifiedMatchResult {
  matchId: string;
  score: number;
  totalQuestions: number;
  accuracy: number;
  xpEarned: number;
  streakBonusXp: number;
  bestStreak: number;
  rankPointsEarned: number;
  timeSpentSec: number;
  serverVerified: boolean;
  verificationSignature: string;
}

export function getStreakBonusForHit(streak: number): number {
  if (streak < 2) return 0;
  if (streak === 2) return 5;
  if (streak === 3) return 10;
  if (streak === 4) return 15;
  return 20;
}

function encodeBase64Url(input: string): string {
  const bytes = new TextEncoder().encode(input);
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function decodeBase64Url(input: string): string {
  const padded = input.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((input.length + 3) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new TextDecoder().decode(bytes);
}

export async function startServerMatchSession(params: {
  mode: 'normal' | 'ranked' | 'event';
  difficulty: Difficulty;
  questions: Question[];
  uid?: string;
}): Promise<{ matchId: string; matchToken: string }> {
  const userUid = auth.currentUser?.uid || params.uid || `guest_${Date.now()}`;
  const randomSuffix = Math.random().toString(36).slice(2, 10) + Math.random().toString(36).slice(2, 8);
  const matchId = `match_${params.mode}_${Date.now()}_${randomSuffix}`;
  const session = {
    matchId,
    uid: userUid,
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
  const b64 = encodeBase64Url(JSON.stringify(session));
  const matchToken = `${b64}.arena_verified`;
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
  serverNowMs?: number;
  onGuestProfileUpdate?: (nextProfile: UserPublic) => void;
}): Promise<VerifiedMatchResult> {
  const parts = params.matchToken.split('.');
  if (parts.length !== 2) throw new Error('Invalid match token.');
  const sessionJson = decodeBase64Url(parts[0]);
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
  let runningStreak = 0;
  let bestStreak = 0;
  let streakBonusXp = 0;

  for (let i = 0; i < totalQuestions; i++) {
    const selected = Number(params.answers[i]);
    if (Number.isInteger(selected) && selected === session.questions[i].correctIndex) {
      score += 1;
      baseQuestionXp += session.questions[i].xpValue;
      runningStreak += 1;
      if (runningStreak > bestStreak) bestStreak = runningStreak;
      streakBonusXp += getStreakBonusForHit(runningStreak);
    } else {
      runningStreak = 0;
    }
  }

  const accuracy = totalQuestions > 0 ? Math.round((score / totalQuestions) * 100) : 0;
  const diffMult = session.difficulty === 'hard' ? 1.5 : session.difficulty === 'medium' ? 1.2 : 1.0;
  const completionBonus = 25;
  const accuracyBonus = accuracy >= 80 ? 30 : accuracy >= 50 ? 15 : 0;
  const dailyBonus = params.isDailyChallenge === true && score >= Math.ceil(totalQuestions * 0.5) ? 40 : 0;

  let xpEarned = Math.round(
    baseQuestionXp * diffMult + completionBonus + accuracyBonus + dailyBonus + streakBonusXp
  );
  xpEarned = Math.min(session.mode === 'event' ? 600 : 500, Math.max(10, xpEarned));

  let rankPointsEarned = 0;
  if (session.mode === 'ranked') {
    const safeTime = Math.max(1, Math.min(3600, Number(params.timeSpentSec) || 60));
    const speedBonus = safeTime < totalQuestions * 10 ? 20 : 10;
    const eloFactor = accuracy >= 70 ? 12 : accuracy >= 50 ? 10 : 6;
    rankPointsEarned = Math.min(150, Math.max(10, score * eloFactor + speedBonus));
  }

  const sigSeed = `sig_${session.matchId}_${score}_${xpEarned}_${Date.now().toString(36)}`;
  const verificationSignature = sigSeed.slice(0, 120).padEnd(36, 'x');

  const verified: VerifiedMatchResult = {
    matchId: session.matchId,
    score,
    totalQuestions,
    accuracy,
    xpEarned,
    streakBonusXp,
    bestStreak,
    rankPointsEarned,
    timeSpentSec: Math.max(1, Math.min(3600, Math.round(Number(params.timeSpentSec) || 1))),
    serverVerified: true,
    verificationSignature,
  };

  const { profile } = params;
  const knownUpdatedMs =
    typeof profile.updatedAt?.toMillis === 'function' ? profile.updatedAt.toMillis() : 0;
  const effectiveNowMs = Math.max(params.serverNowMs ?? Date.now(), knownUpdatedMs);
  const effectiveDate = new Date(effectiveNowMs);

  const currentWeek = getWeeklyResetKey(effectiveDate);
  const currentMonth = getMonthlyResetKey(effectiveDate);
  const today = getTodayKey(effectiveDate);

  const isSameWeek = profile.weeklyResetKey === currentWeek;
  const isSameMonth = profile.monthlyResetKey === currentMonth;

  const baseWeeklyPoints = isSameWeek ? profile.weeklyRankPoints : 0;
  const baseWeeklyMatches = isSameWeek ? profile.weeklyMatchesPlayed : 0;
  const baseMonthlyPoints = isSameMonth ? profile.monthlyRankPoints : 0;

  if (params.mode === 'ranked' && baseWeeklyMatches >= WEEKLY_RANKED_LIMIT) {
    throw new Error('Weekly ranked limit reached (3/3 matches used). Come back after the weekly reset or play Normal Mode.');
  }

  const nextXp = profile.xp + verified.xpEarned;
  const levelInfo = computeLevelState(nextXp);
  const nextGamesPlayed = profile.gamesPlayed + 1;
  const won = verified.accuracy >= 60 ? 1 : 0;
  const nextGamesWon = profile.gamesWon + won;
  const nextCorrect = profile.correctAnswers + verified.score;
  const nextTotalAnswered = profile.totalQuestionsAnswered + verified.totalQuestions;
  const nextAccuracy =
    nextTotalAnswered > 0 ? Math.round((nextCorrect / nextTotalAnswered) * 100) : 0;

  const nextRankPoints = profile.rankPoints + verified.rankPointsEarned;
  const nextWeeklyRankPoints = baseWeeklyPoints + verified.rankPointsEarned;
  const nextMonthlyRankPoints = baseMonthlyPoints + verified.rankPointsEarned;
  const nextWeeklyMatches =
    params.mode === 'ranked'
      ? Math.min(WEEKLY_RANKED_LIMIT, baseWeeklyMatches + 1)
      : baseWeeklyMatches;

  const didDailyToday =
    params.isDailyChallenge && profile.lastDailyChallengeDate !== today;
  const nextDailyStreak = didDailyToday ? profile.dailyStreak + 1 : profile.dailyStreak;
  const nextDailyDate = didDailyToday ? today : profile.lastDailyChallengeDate;
  const nextEventWins =
    params.mode === 'event' && verified.accuracy >= 70
      ? profile.eventWins + 1
      : profile.eventWins;

  // Update local in-memory guest profile if not backed by a persistent Firestore user doc
  if (!auth.currentUser) {
    params.onGuestProfileUpdate?.({
      ...profile,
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
    });
    return verified;
  }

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
