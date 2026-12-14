import { useEffect, useMemo, useState } from 'react';
import { Award, Crown, Medal, Target, Trophy, Zap } from 'lucide-react';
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

const CATEGORIES: Array<{ id: BoardCategory; label: string }> = [
  { id: 'weekly', label: 'Weekly Ranked' },
  { id: 'monthly', label: 'Monthly Ranked' },
  { id: 'all_time', label: 'All-Time Ranked' },
  { id: 'level', label: 'Highest Level' },
  { id: 'accuracy', label: 'Best Accuracy' },
  { id: 'custom', label: 'Custom Champions' },
  { id: 'event', label: 'Event Champions' },
];

export function LeaderboardView() {
  const { profile } = useAuth();
  const [category, setCategory] = useState<BoardCategory>('weekly');
  const [entries, setEntries] = useState<LeaderboardEntry[]>([]);
  const [loading, setLoading] = useState(true);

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

  const formatPrimaryMetric = (e: LeaderboardEntry): string => {
    switch (category) {
      case 'weekly':
        return `${e.weeklyRankPoints} RP`;
      case 'monthly':
        return `${e.monthlyRankPoints} RP`;
      case 'all_time':
        return `${e.rankPoints} RP`;
      case 'level':
        return `Lv.${e.level} · ${e.xp.toLocaleString()} XP`;
      case 'accuracy':
        return `${e.accuracy}%`;
      case 'custom':
        return `${e.customWins} Wins`;
      case 'event':
        return `${e.eventWins} Wins`;
    }
  };

  const topThree = rankedList.slice(0, 3);
  const restList = rankedList.slice(3);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-extrabold text-white tracking-tight">
            Live Leaderboard
          </h1>
          <p className="text-sm text-slate-400 mt-0.5">
            Real-time standings synchronized directly from Cloud Firestore.
          </p>
        </div>
        <div className="text-xs text-cyan-300 font-mono-num font-semibold">
          {rankedList.length} Active Players
        </div>
      </div>

      {/* Category Selector Tabs */}
      <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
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
              className={`whitespace-nowrap shrink-0 rounded-xl px-4 py-2 text-xs font-semibold transition-all min-h-[42px] cursor-pointer ${
                active
                  ? 'btn-arena-primary text-white'
                  : 'glass-panel text-slate-300 hover:text-white hover:border-white/20'
              }`}
            >
              {cat.label}
            </button>
          );
        })}
      </div>

      {loading ? (
        <div className="glass-panel-accent rounded-3xl p-8 text-center text-sm text-slate-400">
          Loading live standings...
        </div>
      ) : rankedList.length === 0 ? (
        <div className="glass-panel-accent rounded-3xl p-8 text-center text-sm text-slate-400">
          No players ranked in this category yet. Play a match to claim #1!
        </div>
      ) : (
        <>
          {/* Top 3 Podium Cards */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 items-end md:pt-2">
            {topThree.map((entry, idx) => {
              const isMe = entry.uid === profile?.uid;
              const podiumOrder =
                topThree.length === 3
                  ? idx === 0
                    ? 'order-1 md:order-2 md:-translate-y-2'
                    : idx === 1
                      ? 'order-2 md:order-1'
                      : 'order-3'
                  : '';

              const borderStyle =
                idx === 0
                  ? 'glass-panel-accent border-amber-400/55 bg-gradient-to-b from-amber-500/14 to-[#0B1221]/80'
                  : idx === 1
                    ? 'glass-panel border-cyan-400/40 bg-gradient-to-b from-cyan-500/10 to-[#0B1221]/80'
                    : 'glass-panel border-blue-500/35 bg-gradient-to-b from-blue-500/10 to-[#0B1221]/80';

              return (
                <div
                  key={entry.id}
                  className={`rounded-3xl border p-5 sm:p-6 flex flex-col items-center text-center space-y-3 ${borderStyle} ${podiumOrder}`}
                >
                  <div className="flex items-center gap-1.5 font-mono-num text-xs font-bold text-slate-200">
                    {idx === 0 ? (
                      <Crown className="w-4 h-4 text-amber-400" />
                    ) : idx === 1 ? (
                      <Medal className="w-4 h-4 text-cyan-300" />
                    ) : (
                      <Award className="w-4 h-4 text-blue-400" />
                    )}
                    <span>RANK #{idx + 1}</span>
                  </div>

                  <div
                    className={`w-16 h-16 sm:w-18 sm:h-18 rounded-2xl overflow-hidden border-2 bg-[#070B14] ${
                      idx === 0
                        ? 'border-amber-400/60 shadow-[0_0_24px_rgba(245,158,11,0.25)]'
                        : idx === 1
                          ? 'border-cyan-400/50'
                          : 'border-blue-400/50'
                    }`}
                  >
                    <img
                      src={entry.avatarUrl}
                      alt={entry.displayName}
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover"
                    />
                  </div>

                  <div className="min-w-0 w-full">
                    <div className="font-display text-base sm:text-lg font-bold text-white truncate">
                      {entry.displayName} {isMe ? '(You)' : ''}
                    </div>
                    <div className="text-xs text-slate-400 font-mono-num mt-0.5">
                      ID {entry.playerId} · Lv.{entry.level}
                    </div>
                  </div>

                  <div className="font-mono-num text-xl sm:text-2xl font-bold text-cyan-300">
                    {formatPrimaryMetric(entry)}
                  </div>

                  <div className="w-full pt-3 border-t border-white/[0.08] flex items-center justify-center gap-4 text-xs text-slate-400 font-mono-num">
                    <span className="flex items-center gap-1">
                      <Target className="w-3.5 h-3.5 text-emerald-400" />
                      {entry.accuracy}%
                    </span>
                    <span className="flex items-center gap-1">
                      <Zap className="w-3.5 h-3.5 text-cyan-400" />
                      {entry.gamesPlayed}G
                    </span>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Remaining Standings */}
          {restList.length > 0 && (
            <div className="glass-panel rounded-3xl divide-y divide-white/[0.06] overflow-hidden">
              {restList.map((entry, idx) => {
                const pos = idx + 4;
                const isMe = entry.uid === profile?.uid;
                return (
                  <div
                    key={entry.id}
                    className={`flex items-center justify-between gap-3 px-4 sm:px-5 py-3.5 transition-colors ${
                      isMe ? 'bg-cyan-500/12' : 'hover:bg-white/[0.02]'
                    }`}
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <span className="font-mono-num text-sm font-bold text-slate-400 w-7 shrink-0">
                        #{pos}
                      </span>
                      <img
                        src={entry.avatarUrl}
                        alt={entry.displayName}
                        referrerPolicy="no-referrer"
                        className="w-10 h-10 rounded-xl object-cover border border-white/10 shrink-0"
                      />
                      <div className="min-w-0">
                        <div className="text-sm font-semibold text-white truncate">
                          {entry.displayName} {isMe ? '(You)' : ''}
                        </div>
                        <div className="text-xs text-slate-400 font-mono-num">
                          ID {entry.playerId} · Lv.{entry.level} · {entry.accuracy}% Acc
                        </div>
                      </div>
                    </div>

                    <div className="font-mono-num text-sm font-bold text-cyan-300 shrink-0 flex items-center gap-1.5">
                      <Trophy className="w-3.5 h-3.5 text-slate-500 hidden sm:inline" />
                      <span>{formatPrimaryMetric(entry)}</span>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </>
      )}
    </div>
  );
}
