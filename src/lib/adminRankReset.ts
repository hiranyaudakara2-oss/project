import {
  addDoc,
  collection,
  doc,
  getDocs,
  query,
  serverTimestamp,
  where,
  writeBatch,
  type DocumentReference,
  type UpdateData,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from './firebase';
import { getMonthlyResetKey, getWeeklyResetKey } from './progression';
import type { UserPublic } from '../types/arena';

export type RankResetScope = 'ranked_only' | 'full';

export interface RankResetResult {
  scope: RankResetScope;
  usersReset: number;
  leaderboardReset: number;
}

interface BatchOp {
  ref: DocumentReference;
  data: UpdateData<Record<string, unknown>>;
}

const MAX_BATCH_OPS = 400;

export async function resetAllPlayerRanks(
  scope: RankResetScope,
  adminUser: { uid: string; email: string | null }
): Promise<RankResetResult> {
  const weeklyKey = getWeeklyResetKey();
  const monthlyKey = getMonthlyResetKey();

  let userDocs: Array<{ id: string }> = [];
  let leaderboardDocs: Array<{ id: string }> = [];

  try {
    const [usersSnap, lbSnap] = await Promise.all([
      getDocs(collection(db, 'users')),
      getDocs(query(collection(db, 'leaderboard'), where('xp', '>=', 0))),
    ]);
    userDocs = usersSnap.docs.map((d) => ({ id: d.id }));
    leaderboardDocs = lbSnap.docs.map((d) => ({ id: d.id }));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'users/leaderboard');
  }

  const userUpdatePayload: UpdateData<Record<string, unknown>> =
    scope === 'full'
      ? {
          xp: 0,
          level: 1,
          rankPoints: 0,
          weeklyRankPoints: 0,
          monthlyRankPoints: 0,
          weeklyMatchesPlayed: 0,
          weeklyResetKey: weeklyKey,
          monthlyResetKey: monthlyKey,
          gamesPlayed: 0,
          gamesWon: 0,
          correctAnswers: 0,
          totalQuestionsAnswered: 0,
          accuracy: 0,
          customWins: 0,
          eventWins: 0,
          dailyStreak: 0,
          lastDailyChallengeDate: '',
          updatedAt: serverTimestamp(),
        }
      : {
          rankPoints: 0,
          weeklyRankPoints: 0,
          monthlyRankPoints: 0,
          weeklyMatchesPlayed: 0,
          weeklyResetKey: weeklyKey,
          monthlyResetKey: monthlyKey,
          updatedAt: serverTimestamp(),
        };

  const leaderboardUpdatePayload: UpdateData<Record<string, unknown>> =
    scope === 'full'
      ? {
          xp: 0,
          level: 1,
          rankPoints: 0,
          weeklyRankPoints: 0,
          monthlyRankPoints: 0,
          accuracy: 0,
          customWins: 0,
          eventWins: 0,
          gamesPlayed: 0,
          updatedAt: serverTimestamp(),
        }
      : {
          rankPoints: 0,
          weeklyRankPoints: 0,
          monthlyRankPoints: 0,
          updatedAt: serverTimestamp(),
        };

  const ops: BatchOp[] = [
    ...userDocs.map((d) => ({
      ref: doc(db, 'users', d.id),
      data: userUpdatePayload,
    })),
    ...leaderboardDocs.map((d) => ({
      ref: doc(db, 'leaderboard', d.id),
      data: leaderboardUpdatePayload,
    })),
  ];

  try {
    for (let i = 0; i < ops.length; i += MAX_BATCH_OPS) {
      const chunk = ops.slice(i, i + MAX_BATCH_OPS);
      const batch = writeBatch(db);
      for (const op of chunk) {
        batch.update(op.ref, op.data);
      }
      await batch.commit();
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'users/leaderboard');
  }

  // Record immutable admin audit trail (non-blocking if logging fails)
  await addDoc(collection(db, 'adminLogs'), {
    adminUid: adminUser.uid,
    adminEmail: (adminUser.email || '').slice(0, 200),
    action: scope === 'full' ? 'RESET_ALL_RANKS_FULL' : 'RESET_RANKED_POINTS',
    targetId: scope,
    details: `Reset ${scope === 'full' ? 'all ranks, XP, and scores' : 'ranked points'} for ${userDocs.length} users and ${leaderboardDocs.length} leaderboard entries.`.slice(0, 400),
    createdAt: serverTimestamp(),
  }).catch(() => {});

  return {
    scope,
    usersReset: userDocs.length,
    leaderboardReset: leaderboardDocs.length,
  };
}

export function buildResetProfileSnapshot(profile: UserPublic, scope: RankResetScope): UserPublic {
  const weeklyKey = getWeeklyResetKey();
  const monthlyKey = getMonthlyResetKey();
  if (scope === 'full') {
    return {
      ...profile,
      xp: 0,
      level: 1,
      rankPoints: 0,
      weeklyRankPoints: 0,
      monthlyRankPoints: 0,
      weeklyMatchesPlayed: 0,
      weeklyResetKey: weeklyKey,
      monthlyResetKey: monthlyKey,
      gamesPlayed: 0,
      gamesWon: 0,
      correctAnswers: 0,
      totalQuestionsAnswered: 0,
      accuracy: 0,
      customWins: 0,
      eventWins: 0,
      dailyStreak: 0,
      lastDailyChallengeDate: '',
    };
  }
  return {
    ...profile,
    rankPoints: 0,
    weeklyRankPoints: 0,
    monthlyRankPoints: 0,
    weeklyMatchesPlayed: 0,
    weeklyResetKey: weeklyKey,
    monthlyResetKey: monthlyKey,
  };
}

export async function resetUserWeeklyRankedLimit(
  targetUser: { uid: string; displayName?: string; playerId?: string },
  adminUser: { uid: string; email: string | null },
  serverNowMs = Date.now()
): Promise<{ weeklyResetKey: string }> {
  const weeklyKey = getWeeklyResetKey(new Date(serverNowMs));
  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'users', targetUser.uid), {
      weeklyMatchesPlayed: 0,
      weeklyResetKey: weeklyKey,
      updatedAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `users/${targetUser.uid}`);
  }

  await addDoc(collection(db, 'adminLogs'), {
    adminUid: adminUser.uid,
    adminEmail: (adminUser.email || '').slice(0, 200),
    action: 'RESET_USER_RANKED_LIMIT',
    targetId: targetUser.uid,
    details: `Reset weekly ranked match quota to 3/3 for ${targetUser.displayName || targetUser.uid}${targetUser.playerId ? ` (${targetUser.playerId})` : ''}.`.slice(0, 400),
    createdAt: serverTimestamp(),
  }).catch(() => {});

  return { weeklyResetKey: weeklyKey };
}

export async function resetAllWeeklyRankedLimits(
  adminUser: { uid: string; email: string | null },
  serverNowMs = Date.now()
): Promise<{ usersReset: number; weeklyResetKey: string }> {
  const weeklyKey = getWeeklyResetKey(new Date(serverNowMs));

  let userDocs: Array<{ id: string }> = [];
  try {
    const usersSnap = await getDocs(collection(db, 'users'));
    userDocs = usersSnap.docs.map((d) => ({ id: d.id }));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'users');
  }

  try {
    for (let i = 0; i < userDocs.length; i += MAX_BATCH_OPS) {
      const chunk = userDocs.slice(i, i + MAX_BATCH_OPS);
      const batch = writeBatch(db);
      for (const d of chunk) {
        batch.update(doc(db, 'users', d.id), {
          weeklyMatchesPlayed: 0,
          weeklyResetKey: weeklyKey,
          updatedAt: serverTimestamp(),
        });
      }
      await batch.commit();
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'users');
  }

  await addDoc(collection(db, 'adminLogs'), {
    adminUid: adminUser.uid,
    adminEmail: (adminUser.email || '').slice(0, 200),
    action: 'RESET_ALL_RANKED_LIMITS',
    targetId: 'all_users',
    details: `Reset weekly ranked match quota to 3/3 for ${userDocs.length} players.`.slice(0, 400),
    createdAt: serverTimestamp(),
  }).catch(() => {});

  return { usersReset: userDocs.length, weeklyResetKey: weeklyKey };
}

