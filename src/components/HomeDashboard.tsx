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
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  where,
} from 'firebase/firestore';
import { useAuth } from '../context/AuthContext';
import { auth, db } from '../lib/firebase';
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
import { PWAInstallBanner } from './PWAInstallButton';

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

    // 1. Live Admin Announcements (Real-time sync across all users)
    const unsubNotifs = onSnapshot(
      query(
        collection(db, 'notifications'),
        where('isPublished', '==', true),
        limit(25)
      ),
      (snap) => {
        const nowMs = Date.now();
        setNotifications(
          snap.docs
            .map((d) => ({ id: d.id, ...(d.data() as Omit<ArenaNotification, 'id'>) }))
            .filter((n) => !n.expiresAt || n.expiresAt.toMillis() > nowMs)
            .sort((a, b) => (b.createdAt?.toMillis() || 0) - (a.createdAt?.toMillis() || 0))
            .slice(0, 5)
        );
        setLoadingFeed(false);
      },
      () => {
        setLoadingFeed(false);
      }
    );

    if (!auth.currentUser) {
      setRecentNormal([]);
      setRecentRanked([]);
      return () => unsubNotifs();
    }

    // 2. Live Match History & Read Notification Markers
    const unsubNorm = onSnapshot(
      query(
        collection(db, 'normalMatches'),
        where('uid', '==', profile.uid),
        limit(25)
      ),
      (snap) => {
        setRecentNormal(
          snap.docs
            .map((d) => ({ id: d.id, ...(d.data() as Omit<NormalMatch, 'id'>) }))
            .sort((a, b) => (b.createdAt?.toMillis() || 0) - (a.createdAt?.toMillis() || 0))
            .slice(0, 5)
        );
      },
      () => {}
    );

    const unsubRank = onSnapshot(
      query(
        collection(db, 'rankedMatches'),
        where('uid', '==', profile.uid),
        limit(25)
      ),
      (snap) => {
        setRecentRanked(
          snap.docs
            .map((d) => ({ id: d.id, ...(d.data() as Omit<RankedMatch, 'id'>) }))
            .sort((a, b) => (b.createdAt?.toMillis() || 0) - (a.createdAt?.toMillis() || 0))
            .slice(0, 5)
        );
      },
      () => {}
    );

    const unsubRead = onSnapshot(
      query(
        collection(db, 'users', profile.uid, 'readNotifications'),
        limit(30)
      ),
      (snap) => {
        setReadIds(new Set(snap.docs.map((d) => d.id)));
      },
      () => {}
    );

    return () => {
      unsubNotifs();
      unsubNorm();
      unsubRank();
      unsubRead();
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
    if (!auth.currentUser) return;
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
    <div className="space-y-6">
      {/* Mobile Native App Install Banner */}
      <PWAInstallBanner />

      {/* Player Identity & XP Progress Hero Card */}
      <motion.section
        initial={{ opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.3, ease: [0.16, 1, 0.3, 1] }}
        className="relative overflow-hidden rounded-3xl glass-panel-accent p-5 sm:p-7"
      >
        <img
          src={HERO_BANNER_URL}
          alt="Arena stage"
          referrerPolicy="no-referrer"
          className="absolute inset-0 w-full h-full object-cover opacity-15 pointer-events-none"
        />
        <div className="absolute inset-0 bg-gradient-to-r from-[#070B14]/95 via-[#0B1221]/88 to-[#0B1221]/70 pointer-events-none" />

        <div className="relative z-10 flex flex-col lg:flex-row lg:items-center justify-between gap-6">
          <div className="flex items-center gap-4 sm:gap-5">
            <div className="relative w-16 h-16 sm:w-20 sm:h-20 rounded-2xl overflow-hidden border-2 border-cyan-400/55 bg-[#070B14] shadow-[0_0_24px_rgba(6,182,212,0.28)] shrink-0">
              <img
                src={profile.avatarUrl}
                alt={profile.displayName}
                referrerPolicy="no-referrer"
                className="w-full h-full object-cover"
              />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2 text-xs text-slate-400">
                <span className="font-mono-num text-cyan-300 font-semibold">
                  ID {profile.playerId}
                </span>
                <span aria-hidden="true">·</span>
                <span className={`font-semibold ${rankTier.colorClass}`}>
                  {rankTier.name}
                </span>
              </div>
              <h1 className="font-display text-xl sm:text-3xl font-extrabold text-white truncate mt-0.5 tracking-tight">
                {profile.displayName}
              </h1>
              <div className="mt-1.5 flex flex-wrap items-center gap-3 text-xs text-slate-300 font-mono-num">
                <span>Level {levelState.level}</span>
                <span aria-hidden="true" className="text-slate-600">/</span>
                <span>{profile.xp.toLocaleString()} Total XP</span>
                <span aria-hidden="true" className="text-slate-600">/</span>
                <span className="text-cyan-300">{profile.rankPoints} RP</span>
              </div>
            </div>
          </div>

          {/* Animated XP Progress + Quick Play */}
          <div className="w-full lg:max-w-sm space-y-3.5">
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-xs">
                <span className="text-slate-300 font-medium">
                  Progress to Level {levelState.level + 1}
                </span>
                <span className="font-mono-num text-cyan-300">
                  {levelState.currentLevelXp} / {levelState.nextLevelXp} XP
                </span>
              </div>
              <div className="h-2.5 w-full rounded-full glass-inset overflow-hidden">
                <motion.div
                  initial={{ width: 0 }}
                  animate={{ width: `${levelState.progressPct}%` }}
                  transition={{ duration: 0.7, ease: [0.16, 1, 0.3, 1] }}
                  className="h-full rounded-full bg-gradient-to-r from-blue-500 via-cyan-400 to-sky-400 shadow-[0_0_12px_rgba(34,211,238,0.45)]"
                />
              </div>
            </div>

            <button
              type="button"
              onClick={() => {
                arenaAudio.playClick();
                onNavigateModes();
              }}
              className="w-full min-h-[48px] flex items-center justify-center gap-2 rounded-xl btn-arena-primary text-sm font-semibold text-white cursor-pointer"
            >
              <Gamepad2 className="w-4 h-4" />
              <span>Play Arena Modes</span>
            </button>
          </div>
        </div>
      </motion.section>

      {/* Core Stats Strip */}
      <section className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
        <div className="glass-panel rounded-2xl p-4 sm:p-5">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span className="font-medium">Games Played</span>
            <div className="w-8 h-8 rounded-lg bg-cyan-500/12 border border-cyan-400/20 flex items-center justify-center">
              <Gamepad2 className="w-4 h-4 text-cyan-400" />
            </div>
          </div>
          <div className="font-mono-num text-2xl sm:text-3xl font-bold text-white mt-2">
            {profile.gamesPlayed}
          </div>
          <div className="text-xs text-slate-400 mt-1 font-mono-num">
            {profile.gamesWon} Wins
          </div>
        </div>

        <div className="glass-panel rounded-2xl p-4 sm:p-5">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span className="font-medium">Accuracy</span>
            <div className="w-8 h-8 rounded-lg bg-emerald-500/12 border border-emerald-400/20 flex items-center justify-center">
              <Target className="w-4 h-4 text-emerald-400" />
            </div>
          </div>
          <div className="font-mono-num text-2xl sm:text-3xl font-bold text-emerald-400 mt-2">
            {profile.accuracy}%
          </div>
          <div className="text-xs text-slate-400 mt-1 font-mono-num">
            {profile.correctAnswers} Correct
          </div>
        </div>

        <div className="glass-panel rounded-2xl p-4 sm:p-5">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span className="font-medium">Weekly Rank</span>
            <div className="w-8 h-8 rounded-lg bg-amber-500/12 border border-amber-400/20 flex items-center justify-center">
              <Trophy className="w-4 h-4 text-amber-400" />
            </div>
          </div>
          <div className="font-mono-num text-2xl sm:text-3xl font-bold text-amber-300 mt-2">
            {weeklyRankPoints} RP
          </div>
          <div className="text-xs text-slate-400 mt-1 font-mono-num">
            {weeklyMatchesUsed}/3 Weekly Matches
          </div>
        </div>

        <div className="glass-panel rounded-2xl p-4 sm:p-5">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span className="font-medium">Daily Streak</span>
            <div className="w-8 h-8 rounded-lg bg-blue-500/12 border border-blue-400/20 flex items-center justify-center">
              <Flame className="w-4 h-4 text-blue-400" />
            </div>
          </div>
          <div className="font-mono-num text-2xl sm:text-3xl font-bold text-blue-300 mt-2">
            {profile.dailyStreak} Days
          </div>
          <div className="text-xs text-slate-400 mt-1">
            {dailyDoneToday ? 'Completed today' : 'Ready to claim'}
          </div>
        </div>
      </section>

      {/* Daily Challenge + Achievements + Announcements + Recent History */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <div className="lg:col-span-5 space-y-5">
          {/* Daily Challenge Card */}
          <div className="glass-panel-accent rounded-3xl p-5 sm:p-6 space-y-4">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-cyan-400 uppercase tracking-wider">
                Daily Challenge
              </span>
              <span className="font-mono-num text-xs font-semibold text-amber-300">
                +40 Bonus XP
              </span>
            </div>
            <div>
              <h2 className="font-display text-xl font-bold text-white">
                {appSettings.dailyChallengeTitle || 'Daily Tech Sprint'}
              </h2>
              <p className="text-xs text-slate-400 leading-relaxed mt-1.5">
                Score at least 50% in today&apos;s 10-question featured sprint to extend your streak and earn bonus XP.
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                arenaAudio.playClick();
                onLaunchDailyChallenge();
              }}
              className="w-full min-h-[46px] flex items-center justify-between rounded-xl bg-cyan-500/14 hover:bg-cyan-500/24 border border-cyan-400/35 px-4 py-3 text-sm font-semibold text-cyan-100 transition-colors cursor-pointer"
            >
              <span>{dailyDoneToday ? 'Play Practice Sprint' : 'Start Daily Challenge'}</span>
              <ChevronRight className="w-4 h-4 text-cyan-300" />
            </button>
          </div>

          {/* Achievements */}
          <div className="glass-panel rounded-3xl p-5 sm:p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-base font-bold text-white flex items-center gap-2">
                <Award className="w-4 h-4 text-cyan-400" />
                Achievements &amp; Milestones
              </h2>
              <span className="font-mono-num text-xs text-slate-400">
                {achievements.filter((a) => a.unlocked).length}/{achievements.length}
              </span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {achievements.map((ach) => (
                <div
                  key={ach.id}
                  className={`rounded-xl border p-3.5 transition-colors ${
                    ach.unlocked
                      ? 'bg-cyan-500/10 border-cyan-400/35'
                      : 'glass-inset opacity-60'
                  }`}
                >
                  <div className="text-xs font-semibold text-white flex items-center justify-between gap-2">
                    <span className="truncate">{ach.title}</span>
                    {ach.unlocked && <Zap className="w-3.5 h-3.5 text-cyan-400 shrink-0" />}
                  </div>
                  <div className="text-[11px] text-slate-400 mt-1 leading-snug">
                    {ach.description}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>

        <div className="lg:col-span-7 space-y-5">
          {/* Live Announcements */}
          <div className="glass-panel-accent rounded-3xl p-5 sm:p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-base font-bold text-white flex items-center gap-2">
                <Bell className="w-4 h-4 text-cyan-400" />
                Live Arena Announcements
              </h2>
              <span className="font-mono-num text-xs text-cyan-300">
                {notifications.filter((n) => !readIds.has(n.id)).length} Unread
              </span>
            </div>

            {notifications.length === 0 ? (
              <div className="glass-inset rounded-xl p-4 text-xs text-slate-400">
                No active announcements right now. Admin updates appear here automatically in real time.
              </div>
            ) : (
              <div className="divide-y divide-white/[0.06]">
                {notifications.map((n) => {
                  const isRead = readIds.has(n.id);
                  return (
                    <button
                      key={n.id}
                      type="button"
                      onClick={() => void handleMarkRead(n.id)}
                      className={`w-full text-left py-3.5 first:pt-1 last:pb-1 transition-colors cursor-pointer rounded-xl px-3 -mx-3 ${
                        isRead
                          ? 'hover:bg-white/[0.02]'
                          : 'bg-cyan-500/[0.08] hover:bg-cyan-500/[0.12]'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2 text-xs text-slate-400">
                        <span className="uppercase tracking-wider font-semibold text-cyan-300">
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
                          className="mt-2.5 rounded-xl max-h-40 w-full object-cover border border-white/[0.08]"
                        />
                      )}
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Recent Match History */}
          <div className="glass-panel rounded-3xl p-5 sm:p-6 space-y-4">
            <h2 className="font-display text-base font-bold text-white">Recent Match History</h2>
            {loadingFeed ? (
              <div className="text-xs text-slate-400 py-4">Loading match history...</div>
            ) : combinedHistory.length === 0 ? (
              <div className="glass-inset rounded-xl p-4 text-xs text-slate-400">
                No matches played yet. Jump into Normal Mode or Custom Multiplayer to record your first match.
              </div>
            ) : (
              <div className="divide-y divide-white/[0.06]">
                {combinedHistory.map((m) => (
                  <div
                    key={m.id}
                    className="py-3 first:pt-0 last:pb-0 flex items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <div className="text-sm font-semibold text-white truncate">
                        {m.label}
                      </div>
                      <div className="text-xs text-slate-400 mt-0.5">
                        {m.mode} · {m.accuracy}% accuracy
                      </div>
                    </div>
                    <div className="text-right font-mono-num shrink-0">
                      <div className="text-sm font-bold text-slate-100">{m.score}</div>
                      <div className="text-xs text-cyan-400">+{m.xp} XP</div>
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
