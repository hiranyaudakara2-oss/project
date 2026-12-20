import type { UserPublic } from '../types/arena';

export const BRAND_LOGO_URL = '/src/assets/images/tech_quiz_arena_logo_1797077883190.jpg';
export const HERO_BANNER_URL = '/src/assets/images/arena_hero_banner_1797077886007.jpg';
export const EVENT_BANNER_URL = '/src/assets/images/event_championship_banner_1797077886711.jpg';

export interface AvatarOption {
  id: string;
  label: string;
  url: string;
}

export const GAMING_AVATARS: AvatarOption[] = [
  {
    id: 'cyber-striker',
    label: 'Cyber Striker',
    url: '/src/assets/images/avatar_cyber_striker_1797077885583.jpg',
  },
  {
    id: 'quantum-sage',
    label: 'Quantum Sage',
    url: '/src/assets/images/avatar_quantum_sage_1797077885003.jpg',
  },
  {
    id: 'neural-knight',
    label: 'Neural Knight',
    url: '/src/assets/images/avatar_neural_knight_1797077886555.jpg',
  },
  {
    id: 'arena-crest',
    label: 'Arena Crest',
    url: '/src/assets/images/tech_quiz_arena_logo_1797077883190.jpg',
  },
];

export function xpForNextLevel(level: number): number {
  return level * 200;
}

export function totalXpForLevel(level: number): number {
  let total = 0;
  for (let i = 1; i < level; i++) {
    total += xpForNextLevel(i);
  }
  return total;
}

export function computeLevelState(totalXp: number) {
  let level = 1;
  let remaining = Math.max(0, totalXp);
  while (remaining >= xpForNextLevel(level) && level < 500) {
    remaining -= xpForNextLevel(level);
    level += 1;
  }
  const needed = xpForNextLevel(level);
  const progressPct = Math.min(100, Math.round((remaining / needed) * 100));
  return {
    level,
    currentLevelXp: remaining,
    nextLevelXp: needed,
    progressPct,
  };
}

export function getRankTier(rankPoints: number): { name: string; colorClass: string } {
  if (rankPoints >= 1500) return { name: 'Grandmaster Quantum', colorClass: 'text-amber-300' };
  if (rankPoints >= 900) return { name: 'Diamond Apex', colorClass: 'text-cyan-300' };
  if (rankPoints >= 500) return { name: 'Platinum Matrix', colorClass: 'text-indigo-300' };
  if (rankPoints >= 250) return { name: 'Gold Core', colorClass: 'text-yellow-400' };
  if (rankPoints >= 100) return { name: 'Silver Node', colorClass: 'text-slate-300' };
  return { name: 'Bronze Circuit', colorClass: 'text-orange-300' };
}

export const WEEKLY_RANKED_LIMIT = 3;

export function getWeeklyResetKey(date = new Date()): string {
  const d = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
  const dayNum = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil(((d.getTime() - yearStart.getTime()) / 86400000 + 1) / 7);
  return `${d.getUTCFullYear()}-W${String(weekNo).padStart(2, '0')}`;
}

export function getNextWeeklyResetMs(nowMs = Date.now()): number {
  const now = new Date(nowMs);
  const nextMonday = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  const daysUntilMonday = 8 - (nextMonday.getUTCDay() || 7);
  nextMonday.setUTCDate(nextMonday.getUTCDate() + daysUntilMonday);
  return nextMonday.getTime();
}

export function formatResetCountdown(remainingMs: number): string {
  const clamped = Math.max(0, Math.floor(remainingMs / 1000));
  const days = Math.floor(clamped / 86400);
  const hours = Math.floor((clamped % 86400) / 3600);
  const minutes = Math.floor((clamped % 3600) / 60);
  const seconds = clamped % 60;

  if (days > 0) {
    return `${days}d ${hours}h ${String(minutes).padStart(2, '0')}m`;
  }
  if (hours > 0) {
    return `${hours}h ${String(minutes).padStart(2, '0')}m ${String(seconds).padStart(2, '0')}s`;
  }
  if (minutes > 0) {
    return `${minutes}m ${String(seconds).padStart(2, '0')}s`;
  }
  return `${seconds}s`;
}

export interface WeeklyRankedQuota {
  used: number;
  remaining: number;
  limit: number;
  isLocked: boolean;
  currentWeekKey: string;
  nextResetAtMs: number;
  remainingMs: number;
  countdownLabel: string;
}

export function getWeeklyRankedQuota(
  profile: Pick<UserPublic, 'weeklyMatchesPlayed' | 'weeklyResetKey'>,
  nowMs = Date.now()
): WeeklyRankedQuota {
  const currentWeekKey = getWeeklyResetKey(new Date(nowMs));
  const usedRaw = profile.weeklyResetKey === currentWeekKey ? profile.weeklyMatchesPlayed : 0;
  const used = Math.min(WEEKLY_RANKED_LIMIT, Math.max(0, usedRaw));
  const remaining = Math.max(0, WEEKLY_RANKED_LIMIT - used);
  const nextResetAtMs = getNextWeeklyResetMs(nowMs);
  const remainingMs = Math.max(0, nextResetAtMs - nowMs);

  return {
    used,
    remaining,
    limit: WEEKLY_RANKED_LIMIT,
    isLocked: remaining <= 0,
    currentWeekKey,
    nextResetAtMs,
    remainingMs,
    countdownLabel: formatResetCountdown(remainingMs),
  };
}

export function getMonthlyResetKey(date = new Date()): string {
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}`;
}

export function getTodayKey(date = new Date()): string {
  return date.toISOString().slice(0, 10);
}

export interface AchievementBadge {
  id: string;
  title: string;
  description: string;
  unlocked: boolean;
}

export function getPlayerAchievements(profile: UserPublic): AchievementBadge[] {
  return [
    {
      id: 'first-blood',
      title: 'Arena Rookie',
      description: 'Complete your first quiz match',
      unlocked: profile.gamesPlayed >= 1,
    },
    {
      id: 'ranked-ready',
      title: 'Ranked Contender',
      description: 'Compete in the Ranked Arena',
      unlocked: profile.gamesPlayed >= 1,
    },
    {
      id: 'sharpshooter',
      title: 'Precision Mind',
      description: 'Maintain 80%+ overall accuracy',
      unlocked: profile.gamesPlayed >= 3 && profile.accuracy >= 80,
    },
    {
      id: 'multiplayer-victor',
      title: 'Room Champion',
      description: 'Win a Custom Multiplayer room',
      unlocked: profile.customWins >= 1,
    },
    {
      id: 'event-competitor',
      title: 'Event Striker',
      description: 'Win or place top in an Event match',
      unlocked: profile.eventWins >= 1,
    },
    {
      id: 'streak-master',
      title: 'Daily Streak 3',
      description: 'Complete 3 Daily Challenges',
      unlocked: profile.dailyStreak >= 3,
    },
  ];
}

export function generateCandidatePlayerId(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let result = '';
  for (let i = 0; i < 5; i++) {
    result += chars[Math.floor(Math.random() * chars.length)];
  }
  return result;
}

export function generateRoomCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let result = '';
  for (let i = 0; i < 6; i++) {
    result += chars[Math.floor(Math.random() * chars.length)];
  }
  return result;
}
