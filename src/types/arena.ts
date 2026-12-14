import type { Timestamp } from 'firebase/firestore';

export type Difficulty = 'easy' | 'medium' | 'hard';
export type NavTab = 'home' | 'modes' | 'leaderboard' | 'settings';

export interface UserPublic {
  uid: string;
  playerId: string;
  displayName: string;
  avatarUrl: string;
  xp: number;
  level: number;
  rankPoints: number;
  weeklyRankPoints: number;
  monthlyRankPoints: number;
  weeklyMatchesPlayed: number;
  weeklyResetKey: string;
  monthlyResetKey: string;
  gamesPlayed: number;
  gamesWon: number;
  correctAnswers: number;
  totalQuestionsAnswered: number;
  accuracy: number;
  customWins: number;
  eventWins: number;
  dailyStreak: number;
  lastDailyChallengeDate: string;
  soundEnabled: boolean;
  musicEnabled: boolean;
  notificationsEnabled: boolean;
  isSuspended: boolean;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface UserPrivate {
  uid: string;
  email: string;
  fullName: string;
  schoolName: string;
  birthday: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface Subject {
  id: string;
  name: string;
  description: string;
  icon: string;
  isActive: boolean;
  questionCount: number;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface Question {
  id: string;
  subjectId: string;
  subjectName: string;
  difficulty: Difficulty;
  questionText: string;
  imageUrl: string;
  options: [string, string, string, string];
  correctIndex: number;
  explanation: string;
  timeLimitSec: number;
  xpValue: number;
  status: 'published' | 'draft';
  eventId: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface NormalMatch {
  id: string;
  uid: string;
  subjectId: string;
  subjectName: string;
  difficulty: Difficulty;
  score: number;
  totalQuestions: number;
  accuracy: number;
  xpEarned: number;
  timeSpentSec: number;
  isDailyChallenge: boolean;
  serverVerified: boolean;
  verificationSignature: string;
  createdAt?: Timestamp;
}

export interface RankedMatch {
  id: string;
  uid: string;
  playerName: string;
  playerId: string;
  weeklyResetKey: string;
  score: number;
  totalQuestions: number;
  accuracy: number;
  rankPointsEarned: number;
  xpEarned: number;
  timeSpentSec: number;
  serverVerified: boolean;
  verificationSignature: string;
  createdAt?: Timestamp;
}

export interface RankedSeason {
  id: string;
  title: string;
  seasonKey: string;
  rewardSummary: string;
  isActive: boolean;
  startAt?: Timestamp;
  endAt?: Timestamp;
}

export interface AdminUserRecord {
  uid: string;
  email: string;
  displayName: string;
  role: 'admin';
  createdAt?: Timestamp;
}

export interface RoomQuestion {
  id: string;
  subjectName: string;
  difficulty: Difficulty;
  questionText: string;
  imageUrl: string;
  options: [string, string, string, string];
  correctIndex: number;
  explanation: string;
  timeLimitSec: number;
  xpValue: number;
}

export interface RoomPlayer {
  uid: string;
  displayName: string;
  playerId: string;
  avatarUrl: string;
  isReady: boolean;
  score: number;
  correctCount: number;
  connected: boolean;
  lastAnsweredIndex: number;
  lastSelectedIndex: number;
  joinedAt?: number;
}

export interface CustomRoom {
  id: string;
  roomCode: string;
  hostUid: string;
  hostName: string;
  subjectId: string;
  subjectName: string;
  difficulty: Difficulty;
  questionCount: number;
  timePerQuestion: number;
  maxPlayers: number;
  playerCount: number;
  status: 'waiting' | 'playing' | 'finished';
  players: Record<string, RoomPlayer>;
  playerUids: string[];
  questions: RoomQuestion[];
  currentQuestionIndex?: number;
  questionStartedAt?: number;
  revealAnswer?: boolean;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface ArenaEvent {
  id: string;
  title: string;
  description: string;
  bannerUrl: string;
  rulesText: string;
  rewardText: string;
  questionIds: string[];
  timePerQuestion: number;
  isPublished: boolean;
  startAt?: Timestamp;
  endAt?: Timestamp;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface EventParticipant {
  id: string;
  eventId: string;
  uid: string;
  displayName: string;
  playerId: string;
  avatarUrl: string;
  score: number;
  totalQuestions: number;
  accuracy: number;
  timeSpentSec: number;
  xpEarned: number;
  serverVerified: boolean;
  verificationSignature: string;
  createdAt?: Timestamp;
}

export interface ArenaNotification {
  id: string;
  title: string;
  message: string;
  imageUrl: string;
  category: 'announcement' | 'event' | 'update' | 'reward';
  targetAudience: 'all' | 'ranked' | 'new_players';
  isPublished: boolean;
  publishAt?: Timestamp;
  expiresAt?: Timestamp;
  createdAt?: Timestamp;
}

export interface LeaderboardEntry {
  id: string;
  uid: string;
  playerId: string;
  displayName: string;
  avatarUrl: string;
  level: number;
  xp: number;
  rankPoints: number;
  weeklyRankPoints: number;
  monthlyRankPoints: number;
  accuracy: number;
  customWins: number;
  eventWins: number;
  gamesPlayed: number;
  updatedAt?: Timestamp;
}

export interface AppSettings {
  maintenanceMode: boolean;
  maintenanceMessage: string;
  currentVersion: string;
  latestVersion: string;
  releaseNotes: string;
  updateAnnouncement: string;
  dailyChallengeTitle: string;
  dailyChallengeSubjectId: string;
  updatedBy: string;
  updatedAt?: Timestamp;
}

export interface AdminLog {
  id: string;
  adminUid: string;
  adminEmail: string;
  action: string;
  targetId: string;
  details: string;
  createdAt?: Timestamp;
}

export const FIELD_LIMITS = {
  DISPLAY_NAME_MIN: 2,
  DISPLAY_NAME_MAX: 40,
  FULL_NAME_MIN: 2,
  FULL_NAME_MAX: 80,
  SCHOOL_NAME_MIN: 2,
  SCHOOL_NAME_MAX: 120,
  QUESTION_TEXT_MAX: 600,
  OPTION_MAX: 200,
  EXPLANATION_MAX: 500,
  EVENT_TITLE_MAX: 100,
  EVENT_DESC_MAX: 600,
  NOTIF_TITLE_MAX: 100,
  NOTIF_MSG_MAX: 600,
  MAINTENANCE_MSG_MAX: 300,
} as const;
