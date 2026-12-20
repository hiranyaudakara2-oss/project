import { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import {
  ArrowDownCircle,
  Award,
  Crown,
  Medal,
  Search,
  Target,
  Trophy,
  X,
  Zap,
} from 'lucide-react';
import { collection, limit, onSnapshot, query, where } from 'firebase/firestore';
import { useAuth } from '../context/AuthContext';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import { arenaAudio } from '../lib/audio';
import type { LeaderboardEntry } from '../types/arena';

type BoardCategory =
  | 'weekly'
  | 'monthly'
  | 'all_time'
  | 'level'
  | 'accuracy'
  | 'custom'
  | 'event';

const CATEGORIES: Array<{ id: BoardCategory; label: string; short: string }> = [
  { id: 'weekly', label: 'Weekly Ranked', short: 'Weekly' },
  { id: 'monthly', label: 'Monthly Ranked', short: 'Monthly' },
  { id: 'all_time', label: 'All-Time Ranked', short: 'All-Time' },
  { id: 'level', label: 'Highest Level', short: 'Level' },
  { id: 'accuracy', label: 'Best Accuracy', short: 'Accuracy' },
  { id: 'custom', label: 'Custom Champions', short: 'Custom' },
  { id: 'event', label: 'Event Champions', short: 'Events' },
];

const ARENA_EASE: [number, number, number, number] = [0.22, 1, 0.36, 1];

interface PodiumStyle {
  badgeBg: string;
  badgeText: string;
  ring: string;
  cardBorder: string;
  cardBg: string;
  metricText: string;
  pedestalBg: string;
  iconColor: string;
  orderClass: string;
  avatarSize: string;
  pedestalH: string;
}

const PODIUM_STYLES: Record<1 | 2 | 3, PodiumStyle> = {
  1: {
    badgeBg: 'bg-amber-400/20 border-amber-300/60',
    badgeText: 'text-amber-200',
    ring: 'border-amber-400/80 shadow-[0_0_24px_rgba(245,158,11,0.34)]',
    cardBorder: 'border-amber-400/45',
    cardBg: 'bg-gradient-to-b from-amber-500/16 via-[#0E1629]/88 to-[#0B1221]/92',
    metricText: 'text-amber-300',
    pedestalBg: 'from-amber-400/45 to-amber-500/10 border-t border-amber-300/45',
    iconColor: 'text-amber-300',
    orderClass: 'order-2 z-10',
    avatarSize: 'w-14 h-14 sm:w-20 sm:h-20',
    pedestalH: 'h-3 sm:h-5',
  },
  2: {
    badgeBg: 'bg-slate-200/15 border-slate-300/55',
    badgeText: 'text-slate-100',
    ring: 'border-slate-300/75 shadow-[0_0_18px_rgba(203,213,225,0.22)]',
    cardBorder: 'border-slate-300/35',
    cardBg: 'bg-gradient-to-b from-slate-300/12 via-[#0C1425]/88 to-[#0B1221]/92',
    metricText: 'text-slate-100',
    pedestalBg: 'from-slate-300/35 to-slate-400/8 border-t border-slate-200/40',
    iconColor: 'text-slate-200',
    orderClass: 'order-1',
    avatarSize: 'w-12 h-12 sm:w-16 sm:h-16',
    pedestalH: 'h-2 sm:h-3.5',
  },
  3: {
    badgeBg: 'bg-orange-400/18 border-orange-400/55',
    badgeText: 'text-orange-200',
    ring: 'border-orange-400/75 shadow-[0_0_18px_rgba(251,146,60,0.22)]',
    cardBorder: 'border-orange-400/35',
    cardBg: 'bg-gradient-to-b from-orange-500/12 via-[#0C1425]/88 to-[#0B1221]/92',
    metricText: 'text-orange-200',
    pedestalBg: 'from-orange-400/35 to-orange-500/8 border-t border-orange-300/40',
    iconColor: 'text-orange-300',
    orderClass: 'order-3',
    avatarSize: 'w-12 h-12 sm:w-16 sm:h-16',
    pedestalH: 'h-1.5 sm:h-2.5',
  },
};

export function LeaderboardView() {
  const { profile } = useAuth();
  const prefersReducedMotion = useReducedMotion();
  const [category, setCategory] = useState<BoardCategory>('weekly');
  const [entries, setEntries] = useState<LeaderboardEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [highlightMe, setHighlightMe] = useState(false);
  const [isMyRowInView, setIsMyRowInView] = useState(true);
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const q = query(
      collection(db, 'leaderboard'),
      where('xp', '>=', 0),
      limit(100)
    );
    const unsub = onSnapshot(
      q,
      (snap) => {
        setEntries(
          snap.docs.map((d) => ({
            id: d.id,
            ...(d.data() as Omit<LeaderboardEntry, 'id'>),
          }))
        );
        setLoading(false);
      },
      (err) => {
        setLoading(false);
        handleFirestoreError(err, OperationType.LIST, 'leaderboard');
      }
    );
    return unsub;
  }, []);

  const rankedList = useMemo(() => {
    const list = [...entries];
    switch (category) {
      case 'weekly':
        return list.sort((a, b) => b.weeklyRankPoints - a.weeklyRankPoints || b.xp - a.xp);
      case 'monthly':
        return list.sort((a, b) => b.monthlyRankPoints - a.monthlyRankPoints || b.xp - a.xp);
      case 'all_time':
        return list.sort((a, b) => b.rankPoints - a.rankPoints || b.xp - a.xp);
      case 'level':
        return list.sort((a, b) => b.level - a.level || b.xp - a.xp);
      case 'accuracy':
        return list
          .filter((e) => e.gamesPlayed >= 1)
          .sort((a, b) => b.accuracy - a.accuracy || b.gamesPlayed - a.gamesPlayed);
      case 'custom':
        return list.sort((a, b) => b.customWins - a.customWins || b.xp - a.xp);
      case 'event':
        return list.sort((a, b) => b.eventWins - a.eventWins || b.xp - a.xp);
    }
  }, [entries, category]);

  const positionedList = useMemo(
    () => rankedList.map((entry, idx) => ({ entry, rank: idx + 1 })),
    [rankedList]
  );

  const normalizedSearch = searchQuery.trim().toLowerCase();
  const isSearching = normalizedSearch.length > 0;

  const filteredList = useMemo(() => {
    if (!isSearching) return positionedList;
    return positionedList.filter(({ entry }) => {
      const nameMatch = entry.displayName.toLowerCase().includes(normalizedSearch);
      const idMatch = entry.playerId.toLowerCase().includes(normalizedSearch);
      return nameMatch || idMatch;
    });
  }, [positionedList, isSearching, normalizedSearch]);

  const myPosition = useMemo(() => {
    if (!profile) return null;
    const found = positionedList.find(({ entry }) => entry.uid === profile.uid);
    if (found) return found;
    return {
      rank: null as number | null,
      entry: {
        id: profile.uid,
        uid: profile.uid,
        playerId: profile.playerId,
        displayName: profile.displayName,
        avatarUrl: profile.avatarUrl,
        level: profile.level,
        xp: profile.xp,
        rankPoints: profile.rankPoints,
        weeklyRankPoints: profile.weeklyRankPoints,
        monthlyRankPoints: profile.monthlyRankPoints,
        accuracy: profile.accuracy,
        customWins: profile.customWins,
        eventWins: profile.eventWins,
        gamesPlayed: profile.gamesPlayed,
      } satisfies LeaderboardEntry,
    };
  }, [positionedList, profile]);

  // Observe whether the current user's row is visible in the viewport / inner scroll list
  useEffect(() => {
    if (!profile || loading || !myPosition || myPosition.rank === null) {
      setIsMyRowInView(false);
      return;
    }

    const rowEl = document.getElementById(`lb-row-${profile.uid}`);
    if (!rowEl) {
      setIsMyRowInView(false);
      return;
    }

    if (typeof IntersectionObserver === 'undefined') {
      setIsMyRowInView(false);
      return;
    }

    const rootEl =
      typeof window !== 'undefined' && window.innerWidth < 768
        ? scrollContainerRef.current
        : null;

    const observer = new IntersectionObserver(
      ([entry]) => {
        setIsMyRowInView(entry.isIntersecting && entry.intersectionRatio >= 0.4);
      },
      {
        root: rootEl,
        threshold: [0, 0.4, 1],
      }
    );

    observer.observe(rowEl);
    return () => observer.disconnect();
  }, [profile, loading, myPosition, category, isSearching, rankedList.length]);

  const formatPrimaryMetric = (e: LeaderboardEntry): string => {
    switch (category) {
      case 'weekly':
        return `${e.weeklyRankPoints.toLocaleString()} RP`;
      case 'monthly':
        return `${e.monthlyRankPoints.toLocaleString()} RP`;
      case 'all_time':
        return `${e.rankPoints.toLocaleString()} RP`;
      case 'level':
        return `Lv.${e.level} · ${e.xp.toLocaleString()} XP`;
      case 'accuracy':
        return `${e.accuracy}%`;
      case 'custom':
        return `${e.customWins} W`;
      case 'event':
        return `${e.eventWins} W`;
    }
  };

  const formatCompactMetric = (e: LeaderboardEntry): string => {
    switch (category) {
      case 'weekly':
        return `${e.weeklyRankPoints.toLocaleString()} RP`;
      case 'monthly':
        return `${e.monthlyRankPoints.toLocaleString()} RP`;
      case 'all_time':
        return `${e.rankPoints.toLocaleString()} RP`;
      case 'level':
        return `Lv.${e.level}`;
      case 'accuracy':
        return `${e.accuracy}%`;
      case 'custom':
        return `${e.customWins} Wins`;
      case 'event':
        return `${e.eventWins} Wins`;
    }
  };

  const handleJumpToMe = () => {
    if (!profile || !myPosition || myPosition.rank === null) return;
    arenaAudio.playClick();
    if (isSearching) setSearchQuery('');
    window.setTimeout(() => {
      const el = document.getElementById(`lb-row-${profile.uid}`);
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'center' });
        setHighlightMe(true);
        window.setTimeout(() => setHighlightMe(false), 1800);
      }
    }, 60);
  };

  const topThree = !isSearching ? positionedList.slice(0, 3) : [];
  const restList = !isSearching ? positionedList.slice(3) : filteredList;
  const shouldPinMyRank = Boolean(myPosition && (myPosition.rank === null || !isMyRowInView));

  return (
    <div
      className={`h-full flex flex-col min-h-0 gap-2 md:h-auto md:block md:space-y-5 ${
        myPosition ? 'md:pb-24' : ''
      }`}
    >
      {/* Desktop Header (Title is in the sleek dynamic mobile top bar on < md) */}
      <div className="hidden md:flex items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-3xl font-extrabold text-white tracking-tight">
            Live Leaderboard
          </h1>
          <p className="text-sm text-slate-400 mt-0.5">
            Real-time standings synchronized directly from Cloud Firestore.
          </p>
        </div>
        <div className="inline-flex items-center gap-2 rounded-full glass-panel px-3.5 py-1.5 text-xs text-cyan-300 font-mono-num font-semibold">
          <span className="relative flex h-2 w-2">
            <span className="arena-dot-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-80" />
            <span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-400" />
          </span>
          {rankedList.length} Active Players
        </div>
      </div>

      {/* Category Selector Pills + Compact Search Bar */}
      <div className="shrink-0 flex flex-col lg:flex-row lg:items-center justify-between gap-2 md:gap-3">
        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5 min-w-0">
          {CATEGORIES.map((cat) => {
            const active = category === cat.id;
            return (
              <button
                key={cat.id}
                type="button"
                onClick={() => {
                  arenaAudio.playClick();
                  setCategory(cat.id);
                }}
                className={`relative whitespace-nowrap shrink-0 rounded-full md:rounded-xl px-3.5 md:px-4 py-1.5 md:py-2 text-xs font-semibold transition-colors min-h-[36px] md:min-h-[40px] cursor-pointer active:scale-[0.96] ${
                  active ? 'text-white' : 'glass-panel text-slate-300 hover:text-white'
                }`}
              >
                {active && (
                  <motion.span
                    layoutId="lb-cat-pill"
                    transition={{ type: 'spring', stiffness: 420, damping: 32 }}
                    className="absolute inset-0 rounded-full md:rounded-xl btn-arena-primary"
                  />
                )}
                <span className="relative z-10 md:hidden">{cat.short}</span>
                <span className="relative z-10 hidden md:inline">{cat.label}</span>
              </button>
            );
          })}
        </div>

        <div className="relative w-full lg:w-72 shrink-0 flex items-center gap-2">
          <div className="relative flex-1">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search name or Player ID..."
              aria-label="Search leaderboard by player name or ID"
              className="w-full rounded-full md:rounded-xl glass-panel pl-9 pr-8 py-2 text-xs sm:text-sm text-white placeholder:text-slate-500 min-h-[38px] md:min-h-[40px] focus:outline-none focus:border-cyan-400/55"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                aria-label="Clear search"
                className="absolute right-2 top-1/2 -translate-y-1/2 p-1 rounded-full text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
          <span className="md:hidden shrink-0 inline-flex items-center gap-1 rounded-full glass-inset px-2.5 py-1.5 text-[10px] font-mono-num font-bold text-cyan-300">
            <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
            {rankedList.length}
          </span>
        </div>
      </div>

      {/* Inner Scrollable Stage (Locked viewport on mobile with hidden scrollbars) */}
      <div
        ref={scrollContainerRef}
        className="flex-1 min-h-0 scroll-inner md:overflow-visible space-y-2.5 md:space-y-5 pb-2 md:pb-0"
      >
        {loading ? (
          <div className="glass-panel-accent rounded-3xl p-8 text-center space-y-3">
            <div className="mx-auto w-7 h-7 rounded-full border-2 border-cyan-400 border-t-transparent animate-spin" />
            <div className="text-xs sm:text-sm text-slate-400">Loading live standings...</div>
          </div>
        ) : rankedList.length === 0 ? (
          <div className="glass-panel-accent rounded-3xl p-8 text-center text-sm text-slate-400">
            No players ranked in this category yet. Play a match to claim #1!
          </div>
        ) : isSearching && filteredList.length === 0 ? (
          <div className="glass-panel-accent rounded-3xl p-8 text-center space-y-3">
            <p className="text-sm text-slate-300">
              No players match{' '}
              <span className="font-semibold text-cyan-300">&ldquo;{searchQuery.trim()}&rdquo;</span>
            </p>
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              className="rounded-xl glass-inset hover:border-cyan-400/40 px-4 py-2 text-xs font-semibold text-cyan-300 cursor-pointer active:scale-[0.96] transition-transform"
            >
              Clear Search
            </button>
          </div>
        ) : (
          <>
            {/* Compact 3-Column Olympic Podium (2nd | 1st | 3rd on both Mobile & Desktop) */}
            {topThree.length > 0 && (
              <div
                className={`grid gap-2 sm:gap-3.5 items-end pt-1 sm:pt-3 ${
                  topThree.length === 1
                    ? 'grid-cols-1 max-w-[220px] mx-auto'
                    : topThree.length === 2
                      ? 'grid-cols-2 max-w-md mx-auto'
                      : 'grid-cols-3'
                }`}
              >
                {topThree.map(({ entry, rank }, idx) => {
                  const isMe = entry.uid === profile?.uid;
                  const style = PODIUM_STYLES[(rank as 1 | 2 | 3) || 3];
                  const Icon = rank === 1 ? Crown : rank === 2 ? Medal : Award;

                  return (
                    <motion.div
                      id={`lb-row-${entry.uid}`}
                      key={entry.id}
                      layout="position"
                      initial={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: 16, scale: 0.94 }}
                      animate={{ opacity: 1, y: 0, scale: 1 }}
                      transition={{
                        duration: 0.34,
                        delay: idx * 0.055,
                        ease: ARENA_EASE,
                        layout: { type: 'spring', stiffness: 360, damping: 30 },
                      }}
                      className={`rounded-2xl sm:rounded-3xl border overflow-hidden backdrop-blur-xl flex flex-col items-center text-center transition-shadow ${
                        style.cardBorder
                      } ${style.cardBg} ${topThree.length === 3 ? style.orderClass : ''} ${
                        highlightMe && isMe
                          ? 'ring-2 ring-cyan-400 shadow-[0_0_28px_rgba(34,211,238,0.45)]'
                          : ''
                      }`}
                    >
                      <div className="w-full px-1.5 pt-2.5 pb-2 sm:px-4 sm:pt-4 sm:pb-3 flex flex-col items-center gap-1.5 sm:gap-2">
                        {/* Gold / Silver / Bronze Rank Badge */}
                        <span
                          className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 font-mono-num text-[10px] sm:text-xs font-extrabold leading-none ${style.badgeBg} ${style.badgeText}`}
                        >
                          <Icon className={`w-3 h-3 sm:w-3.5 sm:h-3.5 ${style.iconColor}`} />
                          <span>#{rank}</span>
                        </span>

                        {/* Avatar */}
                        <div className="relative">
                          <div
                            className={`${style.avatarSize} rounded-full overflow-hidden border-2 bg-[#070B14] ${style.ring}`}
                          >
                            <img
                              src={entry.avatarUrl}
                              alt={entry.displayName}
                              referrerPolicy="no-referrer"
                              className="w-full h-full object-cover"
                            />
                          </div>
                          <span className="absolute -bottom-1 left-1/2 -translate-x-1/2 rounded-full bg-[#070B14] border border-white/15 px-1.5 py-[1px] font-mono-num text-[9px] font-bold text-slate-200 leading-none whitespace-nowrap">
                            Lv.{entry.level}
                          </span>
                        </div>

                        {/* Username */}
                        <div className="w-full min-w-0 pt-0.5">
                          <div className="font-display text-[11px] sm:text-sm font-bold text-white truncate">
                            {entry.displayName}
                          </div>
                          {isMe && (
                            <div className="text-[9px] font-semibold text-cyan-300 uppercase tracking-wider leading-none mt-0.5">
                              You
                            </div>
                          )}
                        </div>

                        {/* Primary Metric (animates smoothly on update/reset) */}
                        <motion.div
                          key={`${category}-${formatCompactMetric(entry)}`}
                          initial={prefersReducedMotion ? false : { opacity: 0.4, scale: 0.92 }}
                          animate={{ opacity: 1, scale: 1 }}
                          transition={{ duration: 0.25, ease: ARENA_EASE }}
                          className={`font-mono-num text-[11px] sm:text-base font-extrabold leading-tight ${style.metricText}`}
                        >
                          {formatCompactMetric(entry)}
                        </motion.div>

                        <div className="hidden sm:flex items-center justify-center gap-3 text-[11px] text-slate-400 font-mono-num pt-1">
                          <span className="flex items-center gap-1">
                            <Target className="w-3 h-3 text-emerald-400" />
                            {entry.accuracy}%
                          </span>
                          <span className="flex items-center gap-1">
                            <Zap className="w-3 h-3 text-cyan-400" />
                            {entry.gamesPlayed}G
                          </span>
                        </div>
                      </div>

                      {/* Subtle Podium Pedestal Base */}
                      <div
                        aria-hidden="true"
                        className={`w-full bg-gradient-to-b ${style.pedestalBg} ${style.pedestalH}`}
                      />
                    </motion.div>
                  );
                })}
              </div>
            )}

            {/* Remaining Standings Rows (Staggered Entrance + Reorder Micro-Animation) */}
            {restList.length > 0 && (
              <div className="space-y-1.5 sm:space-y-2">
                {isSearching && (
                  <div className="px-3 py-1.5 text-[11px] font-medium text-cyan-300">
                    Showing {restList.length} matching player{restList.length === 1 ? '' : 's'}
                  </div>
                )}

                <AnimatePresence initial={false}>
                  {restList.map(({ entry, rank }, idx) => {
                    const isMe = entry.uid === profile?.uid;
                    return (
                      <motion.div
                        id={`lb-row-${entry.uid}`}
                        key={entry.id}
                        layout="position"
                        initial={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: 10 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={{ opacity: 0, scale: 0.97 }}
                        transition={{
                          duration: 0.24,
                          delay: Math.min(idx * 0.03, 0.24),
                          ease: ARENA_EASE,
                          layout: { type: 'spring', stiffness: 360, damping: 32 },
                        }}
                        className={`rounded-2xl border px-3 sm:px-4 py-2.5 sm:py-3 flex items-center justify-between gap-2.5 transition-colors ${
                          highlightMe && isMe
                            ? 'bg-cyan-500/22 border-cyan-400 ring-1 ring-cyan-400/60 shadow-[0_0_24px_rgba(34,211,238,0.28)]'
                            : isMe
                              ? 'bg-cyan-500/12 border-cyan-400/40'
                              : 'glass-panel border-white/[0.07] hover:border-white/[0.16]'
                        }`}
                      >
                        <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
                          <span className="font-mono-num text-xs sm:text-sm font-extrabold text-slate-400 w-7 sm:w-8 text-center shrink-0">
                            #{rank}
                          </span>
                          <img
                            src={entry.avatarUrl}
                            alt={entry.displayName}
                            referrerPolicy="no-referrer"
                            className="w-9 h-9 sm:w-10 sm:h-10 rounded-full object-cover border border-white/15 shrink-0"
                          />
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5 min-w-0">
                              <span className="text-xs sm:text-sm font-semibold text-white truncate">
                                {entry.displayName}
                              </span>
                              {isMe && (
                                <span className="shrink-0 rounded-full bg-cyan-500/20 border border-cyan-400/40 px-1.5 py-[1px] text-[9px] font-bold uppercase text-cyan-300 leading-none">
                                  You
                                </span>
                              )}
                            </div>
                            <div className="text-[10px] sm:text-xs text-slate-400 font-mono-num flex items-center gap-1.5 mt-0.5 truncate">
                              <span className="text-cyan-300/90 font-semibold">Lv.{entry.level}</span>
                              <span>·</span>
                              <span>{entry.accuracy}% Acc</span>
                              <span className="hidden sm:inline">· ID {entry.playerId}</span>
                            </div>
                          </div>
                        </div>

                        <motion.div
                          key={`${category}-${formatPrimaryMetric(entry)}`}
                          initial={prefersReducedMotion ? false : { opacity: 0.45, scale: 0.94 }}
                          animate={{ opacity: 1, scale: 1 }}
                          transition={{ duration: 0.22, ease: ARENA_EASE }}
                          className="font-mono-num text-xs sm:text-sm font-extrabold text-cyan-300 shrink-0 flex items-center gap-1.5"
                        >
                          <Trophy className="w-3.5 h-3.5 text-slate-500 hidden sm:inline" />
                          <span>{formatPrimaryMetric(entry)}</span>
                        </motion.div>
                      </motion.div>
                    );
                  })}
                </AnimatePresence>
              </div>
            )}
          </>
        )}
      </div>

      {/* Sticky "Your Rank" Bar (Slides up only when your row is scrolled out of view or unranked) */}
      <AnimatePresence>
        {myPosition && shouldPinMyRank && (
          <motion.div
            initial={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: 24, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: 24, scale: 0.98 }}
            transition={{ type: 'spring', stiffness: 400, damping: 32 }}
            className="shrink-0 md:fixed md:left-6 md:right-6 md:bottom-4 z-30 md:max-w-5xl md:mx-auto"
          >
            <div className="rounded-2xl bg-[#0B1221]/94 backdrop-blur-2xl border border-cyan-400/45 shadow-[0_12px_36px_rgba(2,6,23,0.8),0_0_24px_rgba(6,182,212,0.18)] px-3 sm:px-5 py-2 sm:py-3 flex items-center justify-between gap-2.5">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="font-mono-num text-xs sm:text-sm font-extrabold text-cyan-300 min-w-[40px] text-center rounded-xl bg-cyan-500/15 border border-cyan-400/35 px-2 py-1 shrink-0">
                  {myPosition.rank !== null ? `#${myPosition.rank}` : '—'}
                </div>
                <img
                  src={myPosition.entry.avatarUrl}
                  alt={myPosition.entry.displayName}
                  referrerPolicy="no-referrer"
                  className="w-8 h-8 sm:w-10 sm:h-10 rounded-full object-cover border border-cyan-400/45 shrink-0"
                />
                <div className="min-w-0">
                  <div className="text-xs sm:text-sm font-bold text-white truncate">
                    {myPosition.entry.displayName}{' '}
                    <span className="text-cyan-300 font-medium text-[11px]">(You)</span>
                  </div>
                  <div className="text-[10px] sm:text-[11px] text-slate-400 font-mono-num truncate">
                    Lv.{myPosition.entry.level} · {myPosition.entry.accuracy}% Acc
                    {myPosition.rank === null ? ' · Unranked' : ''}
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <div className="text-right font-mono-num">
                  <div className="text-xs sm:text-sm font-extrabold text-cyan-300">
                    {formatPrimaryMetric(myPosition.entry)}
                  </div>
                </div>

                {myPosition.rank !== null && (
                  <button
                    type="button"
                    onClick={handleJumpToMe}
                    className="inline-flex items-center gap-1 rounded-xl bg-cyan-500/15 hover:bg-cyan-500/25 border border-cyan-400/35 px-2.5 py-1.5 text-[11px] font-semibold text-cyan-200 transition-all active:scale-[0.95] cursor-pointer"
                    title="Jump to your position"
                  >
                    <ArrowDownCircle className="w-3.5 h-3.5" />
                    <span className="hidden sm:inline">Locate</span>
                  </button>
                )}
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
