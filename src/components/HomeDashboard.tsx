import { useEffect, useState } from 'react';
import { motion } from 'motion/react';
import {
  Award,
  Bell,
  ChevronRight,
  Flame,
  Gamepad2,
  Target,
  Trophy,
  Zap,
} from 'lucide-react';
import {
  collection,
  doc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  where,
} from 'firebase/firestore';
import { useAuth } from '../context/AuthContext';
import { db } from '../lib/firebase';
import { arenaAudio } from '../lib/audio';
import {
  computeLevelState,
  getPlayerAchievements,
  getRankTier,
  getTodayKey,
  getWeeklyResetKey,
  HERO_BANNER_URL,
} from '../lib/progression';
import type { ArenaNotification, NormalMatch, RankedMatch } from '../types/arena';

interface HomeDashboardProps {
  onNavigateModes: () => void;
  onLaunchDailyChallenge: () => void;
}

export function HomeDashboard({
  onNavigateModes,
  onLaunchDailyChallenge,
}: HomeDashboardProps) {
  const { profile, appSettings } = useAuth();
  const [recentNormal, setRecentNormal] = useState<NormalMatch[]>([]);
  const [recentRanked, setRecentRanked] = useState<RankedMatch[]>([]);
  const [notifications, setNotifications] = useState<ArenaNotification[]>([]);
  const [readIds, setReadIds] = useState<Set<string>>(new Set());
  const [loadingFeed, setLoadingFeed] = useState(true);

  useEffect(() => {
    if (!profile) return;
    let active = true;

    const loadDashboardFeeds = async () => {
      setLoadingFeed(true);
      try {
        const [normSnap, rankSnap, notifSnap, readSnap] = await Promise.all([
          getDocs(
            query(
              collection(db, 'normalMatches'),
              where('uid', '==', profile.uid),
              limit(25)
            )
          ).catch(() => null),
          getDocs(
            query(
              collection(db, 'rankedMatches'),
              where('uid', '==', profile.uid),
              limit(25)
            )
          ).catch(() => null),
          getDocs(
            query(
              collection(db, 'notifications'),
              where('isPublished', '==', true),
              limit(25)
            )
          ).catch(() => null),
          getDocs(
            query(
              collection(db, 'users', profile.uid, 'readNotifications'),
              limit(30)
            )
          ).catch(() => null),
        ]);

        if (!active) return;

        if (normSnap) {
          setRecentNormal(
            normSnap.docs
              .map((d) => ({ id: d.id, ...(d.data() as Omit<NormalMatch, 'id'>) }))
              .sort((a, b) => (b.createdAt?.toMillis() || 0) - (a.createdAt?.toMillis() || 0))
              .slice(0, 5)
          );
        }
        if (rankSnap) {
          setRecentRanked(
            rankSnap.docs
              .map((d) => ({ id: d.id, ...(d.data() as Omit<RankedMatch, 'id'>) }))
              .sort((a, b) => (b.createdAt?.toMillis() || 0) - (a.createdAt?.toMillis() || 0))
              .slice(0, 5)
          );
        }
        if (notifSnap) {
          const nowMs = Date.now();
          setNotifications(
            notifSnap.docs
              .map((d) => ({ id: d.id, ...(d.data() as Omit<ArenaNotification, 'id'>) }))
              .filter((n) => !n.expiresAt || n.expiresAt.toMillis() > nowMs)
              .sort((a, b) => (b.createdAt?.toMillis() || 0) - (a.createdAt?.toMillis() || 0))
              .slice(0, 5)
          );
        }
        if (readSnap) {
          setReadIds(new Set(readSnap.docs.map((d) => d.id)));
        }
      } finally {
        if (active) setLoadingFeed(false);
      }
    };

    void loadDashboardFeeds();
    return () => {
      active = false;
    };
  }, [profile]);

  if (!profile) return null;

  const levelState = computeLevelState(profile.xp);
  const rankTier = getRankTier(profile.rankPoints);
  const achievements = getPlayerAchievements(profile);
  const currentWeek = getWeeklyResetKey();
  const weeklyMatchesUsed =
    profile.weeklyResetKey === currentWeek ? profile.weeklyMatchesPlayed : 0;
  const weeklyRankPoints =
    profile.weeklyResetKey === currentWeek ? profile.weeklyRankPoints : 0;
  const dailyDoneToday = profile.lastDailyChallengeDate === getTodayKey();

  const handleMarkRead = async (notifId: string) => {
    if (readIds.has(notifId)) return;
    setReadIds((prev) => new Set(prev).add(notifId));
    try {
      await setDoc(doc(db, 'users', profile.uid, 'readNotifications', notifId), {
        readAt: serverTimestamp(),
      });
    } catch {
      // ignore non-critical read marker failure
    }
  };

  const combinedHistory = [
    ...recentNormal.map((m) => ({
      id: m.id,
      mode: m.isDailyChallenge ? 'Daily' : 'Normal',
      label: m.subjectName,
      score: `${m.score}/${m.totalQuestions}`,
      accuracy: m.accuracy,
      xp: m.xpEarned,
      ts: m.createdAt?.toMillis() || 0,
    })),
    ...recentRanked.map((m) => ({
      id: m.id,
      mode: 'Ranked',
      label: `Season ${m.weeklyResetKey}`,
      score: `${m.score}/${m.totalQuestions}`,
      accuracy: m.accuracy,
      xp: m.xpEarned,
      ts: m.createdAt?.toMillis() || 0,
    })),
  ]
    .sort((a, b) => b.ts - a.ts)
    .slice(0, 6);

  return (
    <div className="space-y-5">
      {/* Player Identity & XP Progress Hero Card */}
      <motion.section
        initial={{ opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0 }}
        className="relative overflow-hidden rounded-2xl bg-[#0D1323] border border-slate-800 p-5 sm:p-6"
      >
        <img
          src={HERO_BANNER_URL}
          alt="Arena stage"
          referrerPolicy="no-referrer"
          className="absolute inset-0 w-full h-full object-cover opacity-20 pointer-events-none"
        />
        <div className="absolute inset-0 bg-gradient-to-r from-[#0D1323] via-[#0D1323]/92 to-[#0D1323]/75 pointer-events-none" />

        <div className="relative z-10 flex flex-col lg:flex-row lg:items-center justify-between gap-5">
          <div className="flex items-center gap-4">
            <img
              src={profile.avatarUrl}
              alt={profile.displayName}
              referrerPolicy="no-referrer"
              className="w-16 h-16 sm:w-20 sm:h-20 rounded-2xl object-cover border-2 border-blue-500/50 shadow-lg shrink-0"
            />
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2 text-xs text-slate-400">
                <span className="font-mono-num text-blue-300 font-semibold">
                  ID {profile.playerId}
                </span>
                <span aria-hidden="true">·</span>
                <span className={`font-semibold ${rankTier.colorClass}`}>
                  {rankTier.name}
                </span>
              </div>
              <h1 className="font-display text-xl sm:text-2xl font-bold text-white truncate mt-0.5">
                {profile.displayName}
              </h1>
              <div className="mt-1 flex flex-wrap items-center gap-3 text-xs text-slate-300 font-mono-num">
                <span>Level {levelState.level}</span>
                <span aria-hidden="true">·</span>
                <span>{profile.xp.toLocaleString()} Total XP</span>
                <span aria-hidden="true">·</span>
                <span>{profile.rankPoints} RP</span>
              </div>
            </div>
          </div>

          {/* Animated XP Progress + Quick Play */}
          <div className="w-full lg:max-w-sm space-y-3">
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-xs">
                <span className="text-slate-300 font-medium">
                  Next Level ({levelState.level + 1})
                </span>
                <span className="font-mono-num text-blue-300">
                  {levelState.currentLevelXp} / {levelState.nextLevelXp} XP
                </span>
              </div>
              <div className="h-2.5 w-full rounded-full bg-slate-900 border border-slate-800 overflow-hidden">
                <motion.div
                  initial={{ width: 0 }}
                  animate={{ width: `${levelState.progressPct}%` }}
                  transition={{ duration: 0.7, ease: [0.16, 1, 0.3, 1] }}
                  className="h-full rounded-full bg-gradient-to-r from-blue-500 via-indigo-500 to-violet-500"
                />
              </div>
            </div>

            <button
              type="button"
              onClick={() => {
                arenaAudio.playClick();
                onNavigateModes();
              }}
              className="w-full min-h-[44px] flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-500 hover:to-indigo-500 text-sm font-semibold text-white shadow-lg shadow-blue-600/20 transition-all cursor-pointer"
            >
              <Gamepad2 className="w-4 h-4" />
              Play Arena Modes
            </button>
          </div>
        </div>
      </motion.section>

      {/* Core Stats Grid (Compact for Mobile + 4-up on Desktop) */}
      <section className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="rounded-2xl bg-[#0D1323] border border-slate-800 p-4">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>Games Played</span>
            <Gamepad2 className="w-4 h-4 text-blue-400" />
          </div>
          <div className="font-mono-num text-2xl font-bold text-white mt-1.5">
            {profile.gamesPlayed}
          </div>
          <div className="text-xs text-slate-400 mt-0.5 font-mono-num">
            {profile.gamesWon} Wins
          </div>
        </div>

        <div className="rounded-2xl bg-[#0D1323] border border-slate-800 p-4">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>Accuracy</span>
            <Target className="w-4 h-4 text-emerald-400" />
          </div>
          <div className="font-mono-num text-2xl font-bold text-emerald-400 mt-1.5">
            {profile.accuracy}%
          </div>
          <div className="text-xs text-slate-400 mt-0.5 font-mono-num">
            {profile.correctAnswers} Correct Answers
          </div>
        </div>

        <div className="rounded-2xl bg-[#0D1323] border border-slate-800 p-4">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>Weekly Rank</span>
            <Trophy className="w-4 h-4 text-amber-400" />
          </div>
          <div className="font-mono-num text-2xl font-bold text-amber-300 mt-1.5">
            {weeklyRankPoints} RP
          </div>
          <div className="text-xs text-slate-400 mt-0.5 font-mono-num">
            {weeklyMatchesUsed}/3 Ranked Matches
          </div>
        </div>

        <div className="rounded-2xl bg-[#0D1323] border border-slate-800 p-4">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>Daily Streak</span>
            <Flame className="w-4 h-4 text-violet-400" />
          </div>
          <div className="font-mono-num text-2xl font-bold text-violet-300 mt-1.5">
            {profile.dailyStreak} Days
          </div>
          <div className="text-xs text-slate-400 mt-0.5">
            {dailyDoneToday ? 'Completed today' : 'Ready to claim'}
          </div>
        </div>
      </section>

      {/* Daily Challenge + Notifications + Recent History */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Left Column: Daily Challenge & Achievements */}
        <div className="lg:col-span-5 space-y-5">
          {/* Daily Challenge Card */}
          <div className="rounded-2xl bg-[#0D1323] border border-slate-800 p-5 space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-blue-400 uppercase tracking-wider">
                Daily Challenge
              </span>
              <span className="font-mono-num text-xs text-amber-300">
                +40 Bonus XP
              </span>
            </div>
            <h2 className="font-display text-lg font-bold text-white">
              {appSettings.dailyChallengeTitle || 'Daily Tech Sprint'}
            </h2>
            <p className="text-xs text-slate-400 leading-relaxed">
              Score at least 50% in today&apos;s 10-question featured sprint to extend your streak and earn bonus XP.
            </p>
            <button
              type="button"
              onClick={() => {
                arenaAudio.playClick();
                onLaunchDailyChallenge();
              }}
              className="w-full min-h-[44px] flex items-center justify-between rounded-xl bg-blue-600/15 hover:bg-blue-600/25 border border-blue-500/40 px-4 py-2.5 text-sm font-semibold text-blue-200 transition-colors cursor-pointer"
            >
              <span>{dailyDoneToday ? 'Play Practice Sprint' : 'Start Daily Challenge'}</span>
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>

          {/* Achievements & Level Rewards */}
          <div className="rounded-2xl bg-[#0D1323] border border-slate-800 p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-base font-bold text-white flex items-center gap-2">
                <Award className="w-4 h-4 text-violet-400" />
                Achievements & Milestones
              </h2>
              <span className="font-mono-num text-xs text-slate-400">
                {achievements.filter((a) => a.unlocked).length}/{achievements.length}
              </span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {achievements.map((ach) => (
                <div
                  key={ach.id}
                  className={`rounded-xl border p-3 ${
                    ach.unlocked
                      ? 'bg-indigo-500/10 border-indigo-500/35'
                      : 'bg-[#090E1B] border-slate-800/70 opacity-60'
                  }`}
                >
                  <div className="text-xs font-semibold text-white flex items-center justify-between gap-2">
                    <span className="truncate">{ach.title}</span>
                    {ach.unlocked && <Zap className="w-3.5 h-3.5 text-amber-400 shrink-0" />}
                  </div>
                  <div className="text-[11px] text-slate-400 mt-1 leading-snug">
                    {ach.description}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Right Column: Announcements & Match History */}
        <div className="lg:col-span-7 space-y-5">
          {/* Announcements */}
          <div className="rounded-2xl bg-[#0D1323] border border-slate-800 p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-base font-bold text-white flex items-center gap-2">
                <Bell className="w-4 h-4 text-blue-400" />
                Arena Announcements
              </h2>
              <span className="font-mono-num text-xs text-slate-400">
                {notifications.filter((n) => !readIds.has(n.id)).length} Unread
              </span>
            </div>

            {notifications.length === 0 ? (
              <div className="rounded-xl bg-[#090E1B] border border-slate-800/80 p-4 text-xs text-slate-400">
                No active announcements right now. Check back for upcoming tournaments and updates.
              </div>
            ) : (
              <div className="space-y-2.5">
                {notifications.map((n) => {
                  const isRead = readIds.has(n.id);
                  return (
                    <button
                      key={n.id}
                      type="button"
                      onClick={() => void handleMarkRead(n.id)}
                      className={`w-full text-left rounded-xl border p-3.5 transition-colors cursor-pointer ${
                        isRead
                          ? 'bg-[#090E1B] border-slate-800/70'
                          : 'bg-blue-500/8 border-blue-500/35 hover:bg-blue-500/12'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2 text-xs text-slate-400">
                        <span className="uppercase tracking-wide font-semibold text-blue-300">
                          {n.category}
                        </span>
                        <span>{isRead ? 'Read' : 'Tap to mark read'}</span>
                      </div>
                      <div className="text-sm font-semibold text-white mt-1">{n.title}</div>
                      <p className="text-xs text-slate-300 mt-1 leading-relaxed">{n.message}</p>
                      {n.imageUrl && (
                        <img
                          src={n.imageUrl}
                          alt={n.title}
                          referrerPolicy="no-referrer"
                          className="mt-2.5 rounded-lg max-h-36 w-full object-cover border border-slate-800"
                        />
                      )}
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Recent Match History */}
          <div className="rounded-2xl bg-[#0D1323] border border-slate-800 p-5 space-y-3">
            <h2 className="font-display text-base font-bold text-white">Recent Match History</h2>
            {loadingFeed ? (
              <div className="text-xs text-slate-400 py-4">Loading match history...</div>
            ) : combinedHistory.length === 0 ? (
              <div className="rounded-xl bg-[#090E1B] border border-slate-800/80 p-4 text-xs text-slate-400">
                No matches played yet. Jump into Normal Mode or Custom Multiplayer to record your first match.
              </div>
            ) : (
              <div className="divide-y divide-slate-800/80">
                {combinedHistory.map((m) => (
                  <div
                    key={m.id}
                    className="py-3 first:pt-0 last:pb-0 flex items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <div className="text-sm font-medium text-white truncate">
                        {m.label}
                      </div>
                      <div className="text-xs text-slate-400">
                        {m.mode} · {m.accuracy}% accuracy
                      </div>
                    </div>
                    <div className="text-right font-mono-num shrink-0">
                      <div className="text-sm font-bold text-slate-100">{m.score}</div>
                      <div className="text-xs text-blue-400">+{m.xp} XP</div>
                    </div>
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
