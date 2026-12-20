import { useEffect, useState } from 'react';
import { motion } from 'motion/react';
import {
  Award,
  Bell,
  Flame,
  Gamepad2,
  Target,
  Trophy,
  Zap,
} from 'lucide-react';
import {
  collection,
  limit,
  onSnapshot,
  query,
  where,
} from 'firebase/firestore';
import { useAuth } from '../context/AuthContext';
import { useServerNow } from '../hooks/useServerNow';
import { auth, db } from '../lib/firebase';
import { arenaAudio } from '../lib/audio';
import {
  computeLevelState,
  getPlayerAchievements,
  getRankTier,
  getTodayKey,
  getWeeklyRankedQuota,
  HERO_BANNER_URL,
} from '../lib/progression';
import type { ArenaNotification, NormalMatch, RankedMatch } from '../types/arena';
import { PWAInstallBanner } from './PWAInstallButton';

interface HomeDashboardProps {
  onNavigateModes: () => void;
  onLaunchDailyChallenge: () => void;
  notifications: ArenaNotification[];
  readIds: Set<string>;
  unreadCount: number;
  onMarkRead: (notifId: string) => Promise<void>;
  focusAlertsToken?: number;
}

export function HomeDashboard({
  onNavigateModes,
  notifications,
  readIds,
  unreadCount,
  onMarkRead,
  focusAlertsToken = 0,
}: HomeDashboardProps) {
  const { profile } = useAuth();
  const serverNowMs = useServerNow({
    minKnownTimestampMs:
      typeof profile?.updatedAt?.toMillis === 'function' ? profile.updatedAt.toMillis() : 0,
    tickMs: 15000,
  });
  const [recentNormal, setRecentNormal] = useState<NormalMatch[]>([]);
  const [recentRanked, setRecentRanked] = useState<RankedMatch[]>([]);
  const [loadingFeed, setLoadingFeed] = useState(true);
  const [mobileTab, setMobileTab] = useState<'alerts' | 'badges' | 'history'>('alerts');

  useEffect(() => {
    if (focusAlertsToken > 0) {
      setMobileTab('alerts');
    }
  }, [focusAlertsToken]);

  useEffect(() => {
    if (!profile) return;

    if (!auth.currentUser) {
      setRecentNormal([]);
      setRecentRanked([]);
      setLoadingFeed(false);
      return;
    }

    // Live Match History
    setLoadingFeed(false);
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

    return () => {
      unsubNorm();
      unsubRank();
    };
  }, [profile]);

  if (!profile) return null;

  const levelState = computeLevelState(profile.xp);
  const rankTier = getRankTier(profile.rankPoints);
  const achievements = getPlayerAchievements(profile);
  const quota = getWeeklyRankedQuota(profile, serverNowMs);
  const weeklyMatchesUsed = quota.used;
  const weeklyRankPoints =
    profile.weeklyResetKey === quota.currentWeekKey ? profile.weeklyRankPoints : 0;
  const dailyDoneToday = profile.lastDailyChallengeDate === getTodayKey(new Date(serverNowMs));

  const handleMarkRead = async (notifId: string) => {
    if (readIds.has(notifId)) return;
    await onMarkRead(notifId);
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
    <div className="h-full flex flex-col min-h-0 gap-2.5 md:h-auto md:block md:space-y-6">
      {/* Mobile Native App Install Banner */}
      <div className="shrink-0 empty:hidden">
        <PWAInstallBanner />
      </div>

      {/* Player Identity & XP Progress Hero Card */}
      <motion.section
        initial={{ opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.3, ease: [0.16, 1, 0.3, 1] }}
        className="shrink-0 relative overflow-hidden rounded-2xl md:rounded-3xl glass-panel-accent p-3.5 sm:p-7"
      >
        <img
          src={HERO_BANNER_URL}
          alt="Arena stage"
          referrerPolicy="no-referrer"
          className="absolute inset-0 w-full h-full object-cover opacity-15 pointer-events-none"
        />
        <div className="absolute inset-0 bg-gradient-to-r from-[#070B14]/95 via-[#0B1221]/88 to-[#0B1221]/70 pointer-events-none" />

        <div className="relative z-10 flex flex-col lg:flex-row lg:items-center justify-between gap-3 md:gap-6">
          <div className="flex items-center gap-3 sm:gap-5">
            <div className="relative w-12 h-12 sm:w-20 sm:h-20 rounded-xl sm:rounded-2xl overflow-hidden border-2 border-cyan-400/55 bg-[#070B14] shadow-[0_0_24px_rgba(6,182,212,0.28)] shrink-0">
              <img
                src={profile.avatarUrl}
                alt={profile.displayName}
                referrerPolicy="no-referrer"
                className="w-full h-full object-cover"
              />
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-1.5 sm:gap-2 text-[11px] sm:text-xs text-slate-400">
                <span className="font-mono-num text-cyan-300 font-semibold">
                  ID {profile.playerId}
                </span>
                <span aria-hidden="true">·</span>
                <span className={`font-semibold ${rankTier.colorClass}`}>
                  {rankTier.name}
                </span>
              </div>
              <h1 className="font-display text-lg sm:text-3xl font-extrabold text-white truncate mt-0.5 tracking-tight">
                {profile.displayName}
              </h1>
              <div className="mt-0.5 sm:mt-1.5 flex flex-wrap items-center gap-2 sm:gap-3 text-[11px] sm:text-xs text-slate-300 font-mono-num">
                <span>Lv.{levelState.level}</span>
                <span aria-hidden="true" className="text-slate-600">/</span>
                <span>{profile.xp.toLocaleString()} XP</span>
                <span aria-hidden="true" className="text-slate-600">/</span>
                <span className="text-cyan-300">{profile.rankPoints} RP</span>
              </div>
            </div>
          </div>

          {/* Animated XP Progress + Quick Play */}
          <div className="w-full lg:max-w-sm space-y-2.5 sm:space-y-3.5">
            <div className="space-y-1">
              <div className="flex items-center justify-between text-[11px] sm:text-xs">
                <span className="text-slate-300 font-medium">
                  Next: Level {levelState.level + 1}
                </span>
                <span className="font-mono-num text-cyan-300">
                  {levelState.currentLevelXp} / {levelState.nextLevelXp} XP
                </span>
              </div>
              <div className="h-2 sm:h-2.5 w-full rounded-full glass-inset overflow-hidden">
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
              className="w-full min-h-[44px] sm:min-h-[48px] flex items-center justify-center gap-2 rounded-xl btn-arena-primary text-xs sm:text-sm font-semibold text-white cursor-pointer"
            >
              <Gamepad2 className="w-4 h-4" />
              <span>Play Arena Modes</span>
            </button>
          </div>
        </div>
      </motion.section>

      {/* Core Stats Strip (Swipeable compact row on mobile, 4-col grid on desktop) */}
      <section className="shrink-0 flex md:grid md:grid-cols-2 lg:grid-cols-4 gap-2 md:gap-3.5 snap-x-carousel md:overflow-visible">
        <div className="glass-panel rounded-2xl p-2.5 sm:p-5 shrink-0 min-w-[126px] md:min-w-0 snap-start">
          <div className="flex items-center justify-between text-[11px] sm:text-xs text-slate-400 gap-2">
            <span className="font-medium truncate">Games</span>
            <div className="w-6 h-6 sm:w-8 sm:h-8 rounded-lg bg-cyan-500/12 border border-cyan-400/20 flex items-center justify-center shrink-0">
              <Gamepad2 className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-cyan-400" />
            </div>
          </div>
          <div className="font-mono-num text-lg sm:text-3xl font-bold text-white mt-1 sm:mt-2">
            {profile.gamesPlayed}
          </div>
          <div className="text-[10px] sm:text-xs text-slate-400 sm:mt-1 font-mono-num">
            {profile.gamesWon} Wins
          </div>
        </div>

        <div className="glass-panel rounded-2xl p-2.5 sm:p-5 shrink-0 min-w-[126px] md:min-w-0 snap-start">
          <div className="flex items-center justify-between text-[11px] sm:text-xs text-slate-400 gap-2">
            <span className="font-medium truncate">Accuracy</span>
            <div className="w-6 h-6 sm:w-8 sm:h-8 rounded-lg bg-emerald-500/12 border border-emerald-400/20 flex items-center justify-center shrink-0">
              <Target className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-emerald-400" />
            </div>
          </div>
          <div className="font-mono-num text-lg sm:text-3xl font-bold text-emerald-400 mt-1 sm:mt-2">
            {profile.accuracy}%
          </div>
          <div className="text-[10px] sm:text-xs text-slate-400 sm:mt-1 font-mono-num">
            {profile.correctAnswers} Correct
          </div>
        </div>

        <div className="glass-panel rounded-2xl p-2.5 sm:p-5 shrink-0 min-w-[126px] md:min-w-0 snap-start">
          <div className="flex items-center justify-between text-[11px] sm:text-xs text-slate-400 gap-2">
            <span className="font-medium truncate">Weekly RP</span>
            <div className="w-6 h-6 sm:w-8 sm:h-8 rounded-lg bg-amber-500/12 border border-amber-400/20 flex items-center justify-center shrink-0">
              <Trophy className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-amber-400" />
            </div>
          </div>
          <div className="font-mono-num text-lg sm:text-3xl font-bold text-amber-300 mt-1 sm:mt-2">
            {weeklyRankPoints}
          </div>
          <div className="text-[10px] sm:text-xs text-slate-400 sm:mt-1 font-mono-num">
            {weeklyMatchesUsed}/{quota.limit} Matches
          </div>
        </div>

        <div className="glass-panel rounded-2xl p-2.5 sm:p-5 shrink-0 min-w-[126px] md:min-w-0 snap-start">
          <div className="flex items-center justify-between text-[11px] sm:text-xs text-slate-400 gap-2">
            <span className="font-medium truncate">Streak</span>
            <div className="w-6 h-6 sm:w-8 sm:h-8 rounded-lg bg-blue-500/12 border border-blue-400/20 flex items-center justify-center shrink-0">
              <Flame className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-blue-400" />
            </div>
          </div>
          <div className="font-mono-num text-lg sm:text-3xl font-bold text-blue-300 mt-1 sm:mt-2">
            {profile.dailyStreak}d
          </div>
          <div className="text-[10px] sm:text-xs text-slate-400 sm:mt-1 truncate">
            {dailyDoneToday ? 'Done today' : 'Ready now'}
          </div>
        </div>
      </section>

      {/* Mobile Segmented Control (No-scroll tab switcher) */}
      <div
        role="tablist"
        aria-label="Dashboard sections"
        className="md:hidden shrink-0 grid grid-cols-3 gap-1 p-1 rounded-2xl glass-panel"
      >
        {(
          [
            { id: 'alerts', label: unreadCount > 0 ? `Alerts (${unreadCount})` : 'Alerts' },
            { id: 'badges', label: 'Badges' },
            { id: 'history', label: 'History' },
          ] as const
        ).map((tab) => {
          const active = mobileTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => {
                arenaAudio.playClick();
                setMobileTab(tab.id);
              }}
              className={`min-h-[38px] rounded-xl text-[11px] font-semibold transition-all active:scale-95 cursor-pointer whitespace-nowrap px-1 inline-flex items-center justify-center gap-1.5 ${
                active
                  ? 'btn-arena-primary text-white'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <span>{tab.label}</span>
              {tab.id === 'alerts' && unreadCount > 0 && (
                <span aria-hidden="true" className="relative flex h-2 w-2 shrink-0">
                  <span className="arena-dot-ping absolute inline-flex h-full w-full rounded-full bg-cyan-300 opacity-80" />
                  <span className="relative inline-flex rounded-full h-2 w-2 bg-cyan-300" />
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* Achievements + Announcements + Recent History */}
      <div className="flex-1 min-h-0 scroll-inner md:overflow-visible grid grid-cols-1 lg:grid-cols-12 gap-3 md:gap-5">
        <div
          className={`lg:col-span-5 space-y-3 md:space-y-5 ${
            mobileTab === 'badges' ? 'block' : 'hidden md:block'
          }`}
        >

          {/* Achievements */}
          <div
            className={`glass-panel rounded-2xl md:rounded-3xl p-4 sm:p-6 space-y-3 md:space-y-4 ${
              mobileTab === 'badges' ? 'block' : 'hidden md:block'
            }`}
          >
            <div className="flex items-center justify-between">
              <h2 className="font-display text-base font-bold text-white flex items-center gap-2">
                <Award className="w-4 h-4 text-cyan-400" />
                Achievements &amp; Milestones
              </h2>
              <span className="font-mono-num text-xs text-slate-400">
                {achievements.filter((a) => a.unlocked).length}/{achievements.length}
              </span>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-2 gap-2">
              {achievements.map((ach) => (
                <div
                  key={ach.id}
                  className={`rounded-xl border p-3 transition-colors ${
                    ach.unlocked
                      ? 'bg-cyan-500/10 border-cyan-400/35'
                      : 'glass-inset opacity-60'
                  }`}
                >
                  <div className="text-xs font-semibold text-white flex items-center justify-between gap-1.5">
                    <span className="truncate">{ach.title}</span>
                    {ach.unlocked && <Zap className="w-3.5 h-3.5 text-cyan-400 shrink-0" />}
                  </div>
                  <div className="text-[11px] text-slate-400 mt-1 leading-snug line-clamp-2">
                    {ach.description}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>

        <div
          className={`lg:col-span-7 space-y-3 md:space-y-5 ${
            mobileTab === 'alerts' || mobileTab === 'history' ? 'block' : 'hidden md:block'
          }`}
        >
          {/* Live Announcements */}
          <div
            className={`glass-panel-accent rounded-2xl md:rounded-3xl p-4 sm:p-6 space-y-3 md:space-y-4 ${
              mobileTab === 'alerts' ? 'block' : 'hidden md:block'
            }`}
          >
            <div className="flex items-center justify-between">
              <h2 className="font-display text-base font-bold text-white flex items-center gap-2">
                <Bell className="w-4 h-4 text-cyan-400" />
                Live Arena Announcements
              </h2>
              <span className="font-mono-num text-xs text-cyan-300">
                {unreadCount} Unread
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
                      className={`w-full text-left py-3 first:pt-1 last:pb-1 transition-colors cursor-pointer rounded-xl px-3 -mx-3 ${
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
          <div
            className={`glass-panel rounded-2xl md:rounded-3xl p-4 sm:p-6 space-y-3 md:space-y-4 ${
              mobileTab === 'history' ? 'block' : 'hidden md:block'
            }`}
          >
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
                    className="py-2.5 md:py-3 first:pt-0 last:pb-0 flex items-center justify-between gap-3"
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
