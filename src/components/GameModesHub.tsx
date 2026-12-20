import { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  ArrowRight,
  CalendarClock,
  Clock,
  Crown,
  Lock,
  Play,
  Shield,
  Swords,
  X,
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
import { getAuthoritativeNowMs, syncServerClockOffset, useServerNow } from '../hooks/useServerNow';
import { db } from '../lib/firebase';
import { arenaAudio } from '../lib/audio';
import { getRankTier, getWeeklyRankedQuota, WEEKLY_RANKED_LIMIT } from '../lib/progression';
import type {
  Difficulty,
  LeaderboardEntry,
  Question,
  RankedSeason,
  Subject,
} from '../types/arena';
import { QuizPlayer } from './QuizPlayer';
import { CustomMultiplayer } from './CustomMultiplayer';
import { EventModeView } from './EventModeView';

interface GameModesHubProps {
  autoLaunchDaily?: boolean;
  onClearAutoLaunch?: () => void;
  initialRoomCode?: string;
  onConsumeInitialRoomCode?: () => void;
}

type ActiveSubView =
  | 'hub'
  | 'normal_setup'
  | 'normal_play'
  | 'ranked_hub'
  | 'ranked_play'
  | 'custom'
  | 'event';

export function GameModesHub({
  autoLaunchDaily,
  onClearAutoLaunch,
  initialRoomCode,
  onConsumeInitialRoomCode,
}: GameModesHubProps) {
  const { profile, appSettings } = useAuth();
  const [view, setView] = useState<ActiveSubView>(() =>
    initialRoomCode ? 'custom' : 'hub'
  );
  const [subjects, setSubjects] = useState<Subject[]>([]);
  const [questions, setQuestions] = useState<Question[]>([]);
  const [seasons, setSeasons] = useState<RankedSeason[]>([]);
  const [rankedTop, setRankedTop] = useState<LeaderboardEntry[]>([]);

  // Normal mode config
  const [selectedSubjectId, setSelectedSubjectId] = useState<string>('');
  const [difficulty, setDifficulty] = useState<Difficulty>('medium');
  const [timeLimitSec, setTimeLimitSec] = useState<number>(20);
  const [matchQuestions, setMatchQuestions] = useState<Question[]>([]);
  const [isDailyRun, setIsDailyRun] = useState(false);
  const [modeError, setModeError] = useState<string | null>(null);
  const [rankedTab, setRankedTab] = useState<'overview' | 'ladder'>('overview');
  const [limitNoticeOpen, setLimitNoticeOpen] = useState(false);

  const serverNowMs = useServerNow({
    minKnownTimestampMs:
      typeof profile?.updatedAt?.toMillis === 'function' ? profile.updatedAt.toMillis() : 0,
    tickMs: 1000,
  });

  useEffect(() => {
    if (!limitNoticeOpen || !profile) return;
    if (!getWeeklyRankedQuota(profile, serverNowMs).isLocked) {
      setLimitNoticeOpen(false);
    }
  }, [limitNoticeOpen, profile, serverNowMs]);

  useEffect(() => {
    if (initialRoomCode) {
      setView('custom');
    }
  }, [initialRoomCode]);

  useEffect(() => {
    const unsubSubj = onSnapshot(
      query(collection(db, 'subjects'), where('isActive', '==', true), limit(30)),
      (snap) => {
        const list = snap.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<Subject, 'id'>),
        }));
        setSubjects(list);
        if (!selectedSubjectId && list.length > 0) {
          setSelectedSubjectId(list[0].id);
        }
      },
      () => {}
    );

    const unsubQ = onSnapshot(
      query(collection(db, 'questions'), where('status', '==', 'published'), limit(200)),
      (snap) => {
        setQuestions(
          snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Question, 'id'>) }))
        );
      },
      () => {}
    );

    const unsubSeason = onSnapshot(
      query(collection(db, 'rankedSeasons'), where('isActive', '==', true), limit(5)),
      (snap) => {
        setSeasons(
          snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<RankedSeason, 'id'>) }))
        );
      },
      () => {}
    );

    const unsubTop = onSnapshot(
      query(collection(db, 'leaderboard'), where('xp', '>=', 0), limit(50)),
      (snap) => {
        const sorted = snap.docs
          .map((d) => ({ id: d.id, ...(d.data() as Omit<LeaderboardEntry, 'id'>) }))
          .sort(
            (a, b) =>
              b.weeklyRankPoints - a.weeklyRankPoints || b.rankPoints - a.rankPoints
          )
          .slice(0, 5);
        setRankedTop(sorted);
      },
      () => {}
    );

    return () => {
      unsubSubj();
      unsubQ();
      unsubSeason();
      unsubTop();
    };
  }, [selectedSubjectId]);

  // Handle Daily Challenge auto-launch from Home
  useEffect(() => {
    if (!autoLaunchDaily || questions.length === 0 || !profile) return;
    const targetSubj = appSettings.dailyChallengeSubjectId;
    let pool = targetSubj
      ? questions.filter((q) => q.subjectId === targetSubj)
      : questions;
    if (pool.length === 0) pool = questions;
    const picked = [...pool].sort(() => Math.random() - 0.5).slice(0, 10);
    setMatchQuestions(picked);
    setIsDailyRun(true);
    setDifficulty('medium');
    setTimeLimitSec(20);
    setView('normal_play');
    onClearAutoLaunch?.();
  }, [autoLaunchDaily, questions, profile, appSettings.dailyChallengeSubjectId, onClearAutoLaunch]);

  if (!profile) return null;

  const quota = getWeeklyRankedQuota(profile, serverNowMs);
  const currentWeek = quota.currentWeekKey;
  const weeklyRemaining = quota.remaining;

  const renderQuotaDots = (compact = false) => (
    <div
      className="flex items-center gap-1"
      aria-label={`${quota.remaining} of ${quota.limit} weekly ranked matches remaining`}
    >
      {Array.from({ length: WEEKLY_RANKED_LIMIT }).map((_, idx) => {
        const available = idx < quota.remaining;
        return (
          <span
            key={idx}
            className={`rounded-full transition-all duration-300 ${
              compact ? 'w-2 h-2' : 'w-2.5 h-2.5'
            } ${
              available
                ? 'bg-amber-400 shadow-[0_0_8px_rgba(251,191,36,0.65)]'
                : 'bg-white/15 border border-white/15'
            }`}
          />
        );
      })}
    </div>
  );

  const limitNoticeModal = (
    <AnimatePresence>
      {limitNoticeOpen && (
        <div
          className="fixed inset-0 z-50 flex items-end md:items-center justify-center p-0 md:p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="weekly-limit-title"
        >
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.2 }}
            onClick={() => setLimitNoticeOpen(false)}
            className="absolute inset-0 bg-[#04070e]/75 backdrop-blur-sm"
          />
          <motion.div
            initial={{ opacity: 0, y: 40, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 32, scale: 0.97 }}
            transition={{ duration: 0.26, ease: [0.22, 1, 0.36, 1] }}
            className="relative w-full md:max-w-md rounded-t-3xl md:rounded-3xl bg-[#0B1221]/95 backdrop-blur-2xl border border-amber-400/35 p-5 sm:p-6 pb-safe shadow-[0_-12px_48px_rgba(2,6,23,0.85)] space-y-4"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="w-11 h-11 rounded-2xl bg-amber-500/15 border border-amber-400/35 flex items-center justify-center text-amber-300 shrink-0">
                  <Lock className="w-5 h-5" />
                </div>
                <div>
                  <h3 id="weekly-limit-title" className="font-display text-lg font-extrabold text-white">
                    Weekly Ranked Limit Reached
                  </h3>
                  <p className="text-xs text-slate-400 mt-0.5">
                    3 / 3 official ranked matches played this week
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setLimitNoticeOpen(false)}
                aria-label="Close notice"
                className="w-9 h-9 rounded-xl glass-inset flex items-center justify-center text-slate-400 hover:text-white cursor-pointer shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="glass-inset rounded-2xl p-4 flex items-center justify-between gap-3 border border-amber-400/20">
              <div className="flex items-center gap-2.5 text-xs text-slate-300">
                <Clock className="w-4 h-4 text-amber-400 shrink-0" />
                <span>Next automatic unlock</span>
              </div>
              <span className="font-mono-num text-sm font-bold text-amber-300">
                {quota.countdownLabel}
              </span>
            </div>

            <p className="text-xs text-slate-300/90 leading-relaxed">
              Your competitive quota resets automatically to <strong className="text-white">3/3 matches</strong> every Monday at 00:00 UTC. Keep sharpening your accuracy in <strong className="text-cyan-300">Normal Mode</strong> for unlimited practice and XP while you wait!
            </p>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
              <button
                type="button"
                onClick={() => {
                  arenaAudio.playClick();
                  setLimitNoticeOpen(false);
                  setView('normal_setup');
                }}
                className="min-h-[46px] inline-flex items-center justify-center gap-2 rounded-xl btn-arena-primary px-4 py-2.5 text-xs font-bold text-white cursor-pointer active:scale-[0.98] transition-transform"
              >
                <Zap className="w-4 h-4" />
                <span>Play Normal Mode</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  arenaAudio.playClick();
                  setLimitNoticeOpen(false);
                }}
                className="min-h-[46px] inline-flex items-center justify-center rounded-xl glass-inset hover:border-white/20 px-4 py-2.5 text-xs font-semibold text-slate-200 cursor-pointer active:scale-[0.98] transition-transform"
              >
                Got It
              </button>
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );

  const startNormalMatch = () => {
    setModeError(null);
    arenaAudio.playClick();
    let pool = questions.filter((q) =>
      selectedSubjectId ? q.subjectId === selectedSubjectId : true
    );
    const diffPool = pool.filter((q) => q.difficulty === difficulty);
    if (diffPool.length >= 5) pool = diffPool;

    if (pool.length === 0) {
      setModeError(
        'No published questions found for this subject yet. Ask Admin to add or seed questions.'
      );
      return;
    }

    const picked = [...pool].sort(() => Math.random() - 0.5).slice(0, 10);
    setMatchQuestions(picked);
    setIsDailyRun(false);
    setView('normal_play');
  };

  const startRankedMatch = async () => {
    setModeError(null);
    await syncServerClockOffset(false);
    const knownUpdatedMs =
      typeof profile.updatedAt?.toMillis === 'function' ? profile.updatedAt.toMillis() : 0;
    const liveQuota = getWeeklyRankedQuota(profile, getAuthoritativeNowMs(knownUpdatedMs));

    if (liveQuota.isLocked) {
      arenaAudio.playClick();
      setLimitNoticeOpen(true);
      return;
    }

    arenaAudio.playClick();
    if (questions.length === 0) {
      setModeError('No published questions available for Ranked Arena yet.');
      return;
    }
    const picked = [...questions].sort(() => Math.random() - 0.5).slice(0, 10);
    setMatchQuestions(picked);
    setView('ranked_play');
  };

  if (view === 'normal_play') {
    const subjName =
      subjects.find((s) => s.id === selectedSubjectId)?.name || 'Mixed Tech';
    return (
      <QuizPlayer
        mode="normal"
        title={isDailyRun ? 'Daily Challenge Sprint' : `${subjName} · Normal`}
        subjectId={selectedSubjectId || 'mixed'}
        subjectName={isDailyRun ? 'Daily Challenge' : subjName}
        difficulty={difficulty}
        questions={matchQuestions}
        timePerQuestion={timeLimitSec}
        profile={profile}
        isDailyChallenge={isDailyRun}
        onExit={() => {
          setIsDailyRun(false);
          setView('hub');
        }}
      />
    );
  }

  if (view === 'ranked_play') {
    return (
      <QuizPlayer
        mode="ranked"
        title={`Weekly Ranked Match · ${currentWeek}`}
        difficulty="hard"
        questions={matchQuestions}
        timePerQuestion={15}
        profile={profile}
        onExit={() => setView('ranked_hub')}
      />
    );
  }

  if (view === 'custom') {
    return (
      <CustomMultiplayer
        profile={profile}
        subjects={subjects}
        allQuestions={questions}
        initialJoinCode={initialRoomCode}
        onConsumeInitialJoinCode={onConsumeInitialRoomCode}
        onBack={() => setView('hub')}
      />
    );
  }

  if (view === 'event') {
    return (
      <EventModeView
        profile={profile}
        allQuestions={questions}
        onBack={() => setView('hub')}
      />
    );
  }

  if (view === 'normal_setup') {
    return (
      <div className="h-full flex flex-col min-h-0 max-w-2xl mx-auto gap-3 md:h-auto md:block md:space-y-5">
        <div className="shrink-0 flex items-center justify-between gap-3">
          <div className="min-w-0">
            <h2 className="font-display text-xl sm:text-2xl font-bold text-white">Normal Mode Setup</h2>
            <p className="text-xs sm:text-sm text-slate-400 truncate">
              10 curated questions · Instant explanations &amp; XP.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setView('hub')}
            className="shrink-0 rounded-xl glass-panel hover:border-white/20 px-4 py-2 text-xs font-semibold text-slate-300 hover:text-white min-h-[44px] md:min-h-[42px] cursor-pointer"
          >
            Back
          </button>
        </div>

        <div className="flex-1 min-h-0 flex flex-col glass-panel-accent rounded-2xl md:rounded-3xl p-4 sm:p-6 gap-4 md:gap-6">
          <div className="flex-1 min-h-0 scroll-inner md:overflow-visible space-y-4 md:space-y-6">
            {modeError && (
              <div className="rounded-xl bg-rose-500/10 border border-rose-500/30 px-4 py-3 text-xs text-rose-300">
                {modeError}
              </div>
            )}

            <div className="space-y-2">
              <label className="block text-xs font-semibold uppercase tracking-wider text-slate-300">
                Select Subject
              </label>
              {subjects.length === 0 ? (
                <div className="glass-inset rounded-xl p-4 text-xs text-slate-400">
                  No subjects created yet. Sign in as Admin to seed or create subjects.
                </div>
              ) : (
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                  {subjects.map((s) => (
                    <button
                      key={s.id}
                      type="button"
                      onClick={() => {
                        arenaAudio.playClick();
                        setSelectedSubjectId(s.id);
                      }}
                      className={`rounded-2xl border p-3 sm:p-3.5 text-left transition-all active:scale-[0.98] cursor-pointer ${
                        selectedSubjectId === s.id
                          ? 'bg-cyan-500/15 border-cyan-400 text-white shadow-[0_0_20px_rgba(6,182,212,0.16)]'
                          : 'glass-inset text-slate-300 hover:border-white/20'
                      }`}
                    >
                      <div className="text-xs sm:text-sm font-semibold truncate">{s.name}</div>
                      <div className="text-[11px] text-slate-400 mt-1 line-clamp-2 hidden sm:block">
                        {s.description}
                      </div>
                    </button>
                  ))}
                </div>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 sm:gap-4">
              <div>
                <label className="block text-xs font-semibold uppercase tracking-wider text-slate-300 mb-2">
                  Difficulty
                </label>
                <div className="grid grid-cols-3 gap-2">
                  {(['easy', 'medium', 'hard'] as Difficulty[]).map((d) => (
                    <button
                      key={d}
                      type="button"
                      onClick={() => setDifficulty(d)}
                      className={`rounded-xl border py-2.5 text-xs font-semibold capitalize min-h-[44px] transition-colors active:scale-95 cursor-pointer ${
                        difficulty === d
                          ? 'bg-cyan-400 border-cyan-300 text-slate-950'
                          : 'glass-inset text-slate-300 hover:border-white/20'
                      }`}
                    >
                      {d}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold uppercase tracking-wider text-slate-300 mb-2">
                  Time per Question
                </label>
                <div className="grid grid-cols-4 gap-2">
                  {[10, 15, 20, 30].map((sec) => (
                    <button
                      key={sec}
                      type="button"
                      onClick={() => setTimeLimitSec(sec)}
                      className={`rounded-xl border py-2.5 font-mono-num text-xs font-semibold min-h-[44px] transition-colors active:scale-95 cursor-pointer ${
                        timeLimitSec === sec
                          ? 'bg-blue-600 border-blue-400 text-white'
                          : 'glass-inset text-slate-300 hover:border-white/20'
                      }`}
                    >
                      {sec}s
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={startNormalMatch}
            className="shrink-0 w-full min-h-[48px] sm:min-h-[50px] flex items-center justify-center gap-2 rounded-xl btn-arena-primary text-sm font-semibold text-white cursor-pointer"
          >
            <Play className="w-4 h-4" />
            <span>Start 10-Question Match</span>
          </button>
        </div>
      </div>
    );
  }

  if (view === 'ranked_hub') {
    const tier = getRankTier(profile.rankPoints);
    const activeSeason = seasons[0];
    return (
      <div className="h-full flex flex-col min-h-0 max-w-4xl mx-auto gap-3 md:h-auto md:block md:space-y-5">
        <div className="shrink-0 flex items-center justify-between gap-3">
          <div className="min-w-0">
            <h2 className="font-display text-xl sm:text-2xl font-bold text-white">Competitive Rank Mode</h2>
            <p className="text-xs sm:text-sm text-slate-400 truncate">
              Weekly season ladder · Earn RP &amp; climb divisions.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setView('hub')}
            className="shrink-0 rounded-xl glass-panel hover:border-white/20 px-4 py-2 text-xs font-semibold text-slate-300 hover:text-white min-h-[44px] md:min-h-[42px] cursor-pointer"
          >
            Back
          </button>
        </div>

        {/* Mobile segmented switcher */}
        <div
          role="tablist"
          aria-label="Ranked sections"
          className="md:hidden shrink-0 grid grid-cols-2 gap-1 p-1 rounded-2xl glass-panel"
        >
          {(
            [
              { id: 'overview', label: 'My Division' },
              { id: 'ladder', label: 'Top Contenders' },
            ] as const
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={rankedTab === t.id}
              onClick={() => {
                arenaAudio.playClick();
                setRankedTab(t.id);
              }}
              className={`min-h-[40px] rounded-xl text-xs font-semibold transition-all cursor-pointer ${
                rankedTab === t.id ? 'btn-arena-primary text-white' : 'text-slate-400'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        {modeError && (
          <div className="shrink-0 rounded-xl bg-rose-500/10 border border-rose-500/30 px-4 py-3 text-xs text-rose-300">
            {modeError}
          </div>
        )}

        <div className="flex-1 min-h-0 scroll-inner md:overflow-visible grid grid-cols-1 lg:grid-cols-12 gap-4 md:gap-5">
          <div
            className={`lg:col-span-7 glass-panel-accent rounded-2xl md:rounded-3xl p-4 sm:p-6 space-y-4 md:space-y-5 h-fit ${
              rankedTab === 'overview' ? 'block' : 'hidden md:block'
            }`}
          >
            <div className="flex items-center justify-between gap-3 border-b border-white/[0.08] pb-3.5 md:pb-4">
              <div>
                <div className="text-xs text-slate-400">Current Division</div>
                <div className={`font-display text-xl sm:text-2xl font-extrabold mt-0.5 ${tier.colorClass}`}>
                  {tier.name}
                </div>
              </div>
              <div className="text-right font-mono-num space-y-1.5">
                <div className="text-[11px] text-slate-400">Weekly Quota</div>
                <div className="flex items-center justify-end gap-2">
                  {renderQuotaDots()}
                  <span
                    className={`text-lg sm:text-xl font-bold ${
                      quota.isLocked ? 'text-rose-300' : 'text-white'
                    }`}
                  >
                    {weeklyRemaining}/{quota.limit}
                  </span>
                </div>
                <div className="text-[10px] text-slate-400 flex items-center justify-end gap-1">
                  <Clock className="w-3 h-3 text-amber-400/80" />
                  <span>
                    {quota.isLocked
                      ? `Unlocks in ${quota.countdownLabel}`
                      : `Resets in ${quota.countdownLabel}`}
                  </span>
                </div>
              </div>
            </div>

            {activeSeason && (
              <div className="glass-inset rounded-2xl p-3.5 sm:p-4 space-y-1">
                <div className="text-xs font-semibold text-cyan-300">{activeSeason.title}</div>
                <div className="text-xs text-slate-400">{activeSeason.rewardSummary}</div>
              </div>
            )}

            <div className="grid grid-cols-3 gap-2 sm:gap-3 text-center">
              <div className="glass-inset rounded-2xl p-3 sm:p-3.5">
                <div className="text-[10px] sm:text-[11px] text-slate-400">Weekly RP</div>
                <div className="font-mono-num text-base sm:text-lg font-bold text-amber-300 mt-1">
                  {profile.weeklyResetKey === currentWeek ? profile.weeklyRankPoints : 0}
                </div>
              </div>
              <div className="glass-inset rounded-2xl p-3 sm:p-3.5">
                <div className="text-[10px] sm:text-[11px] text-slate-400">Monthly RP</div>
                <div className="font-mono-num text-base sm:text-lg font-bold text-cyan-300 mt-1">
                  {profile.monthlyRankPoints}
                </div>
              </div>
              <div className="glass-inset rounded-2xl p-3 sm:p-3.5">
                <div className="text-[10px] sm:text-[11px] text-slate-400">All-Time RP</div>
                <div className="font-mono-num text-base sm:text-lg font-bold text-white mt-1">
                  {profile.rankPoints}
                </div>
              </div>
            </div>

            {quota.isLocked ? (
              <button
                type="button"
                aria-disabled="true"
                onClick={() => {
                  arenaAudio.playClick();
                  setLimitNoticeOpen(true);
                }}
                className="relative w-full min-h-[54px] overflow-hidden rounded-xl bg-slate-900/75 backdrop-blur-xl border border-amber-400/30 px-4 py-3 flex items-center justify-between gap-3 cursor-pointer hover:border-amber-400/50 transition-all active:scale-[0.985]"
              >
                <div className="flex items-center gap-2.5 text-left min-w-0">
                  <div className="w-8 h-8 rounded-lg bg-amber-500/15 border border-amber-400/30 flex items-center justify-center text-amber-300 shrink-0">
                    <Lock className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <div className="text-xs sm:text-sm font-bold text-slate-200 truncate">
                      Ranked Locked (0/3 Left)
                    </div>
                    <div className="font-mono-num text-[11px] text-amber-300">
                      Unlocks in {quota.countdownLabel}
                    </div>
                  </div>
                </div>
                <span className="shrink-0 text-[11px] font-semibold text-cyan-300 underline decoration-cyan-400/40">
                  Details
                </span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => void startRankedMatch()}
                className="w-full min-h-[48px] sm:min-h-[50px] flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-amber-500 to-orange-500 hover:brightness-105 active:scale-[0.985] text-xs sm:text-sm font-bold text-slate-950 cursor-pointer shadow-lg shadow-amber-500/20 transition-all"
              >
                <Crown className="w-4 h-4" />
                <span>Enter Ranked Match (10Q · 15s)</span>
              </button>
            )}
          </div>

          {/* Weekly Ranked Preview */}
          <div
            className={`lg:col-span-5 glass-panel rounded-2xl md:rounded-3xl p-4 sm:p-6 space-y-3 md:space-y-4 h-fit ${
              rankedTab === 'ladder' ? 'block' : 'hidden md:block'
            }`}
          >
            <h3 className="font-display text-base font-bold text-white">Weekly Top Contenders</h3>
            {rankedTop.length === 0 ? (
              <p className="text-xs text-slate-400">
                No ranked scores recorded yet. Play a Ranked Match to take #1!
              </p>
            ) : (
              <div className="divide-y divide-white/[0.06]">
                {rankedTop.map((u, idx) => (
                  <div
                    key={u.uid}
                    className="flex items-center justify-between py-2.5 md:py-3 first:pt-0 last:pb-0"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span className="font-mono-num text-xs font-bold text-slate-400 w-5 shrink-0">
                        #{idx + 1}
                      </span>
                      <img
                        src={u.avatarUrl}
                        alt={u.displayName}
                        referrerPolicy="no-referrer"
                        className="w-8 h-8 rounded-lg object-cover border border-white/10 shrink-0"
                      />
                      <span className="text-xs font-semibold text-white truncate">
                        {u.displayName}
                      </span>
                    </div>
                    <span className="font-mono-num text-xs font-bold text-amber-300 shrink-0">
                      {u.weeklyRankPoints} RP
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
        {limitNoticeModal}
      </div>
    );
  }

  // --- Main 4 Game Mode Selection Grid (2x2 zero-scroll fit on mobile) ---
  return (
    <div className="h-full flex flex-col min-h-0 gap-3 md:h-auto md:block md:space-y-6">
      <div className="shrink-0">
        <h1 className="font-display text-xl sm:text-3xl font-extrabold text-white tracking-tight">
          Select Game Mode
        </h1>
        <p className="text-xs sm:text-sm text-slate-400 mt-0.5 sm:mt-1">
          Choose solo practice, ranked ladder, live 1v1 rooms, or tournaments.
        </p>
      </div>

      <div className="flex-1 min-h-0 grid grid-cols-2 md:grid-cols-2 gap-2.5 sm:gap-5 md:flex-none">
        {/* 1. Normal Mode */}
        <button
          type="button"
          onClick={() => {
            arenaAudio.playClick();
            setView('normal_setup');
          }}
          className="group text-left glass-panel glass-interactive rounded-2xl md:rounded-3xl p-3.5 sm:p-7 flex flex-col justify-between gap-2 md:gap-5 cursor-pointer active:scale-[0.98]"
        >
          <div className="space-y-2.5 sm:space-y-4">
            <div className="flex items-center justify-between gap-2">
              <div className="w-10 h-10 sm:w-12 sm:h-12 rounded-xl sm:rounded-2xl bg-cyan-500/15 border border-cyan-400/35 flex items-center justify-center text-cyan-400 shadow-[0_0_20px_rgba(6,182,212,0.18)] shrink-0">
                <Zap className="w-5 h-5 sm:w-6 sm:h-6" />
              </div>
              <span className="font-mono-num text-[10px] sm:text-xs text-cyan-300/90 font-medium hidden sm:inline">
                10 Questions
              </span>
            </div>
            <div>
              <div className="text-[10px] sm:text-xs text-cyan-400 font-semibold uppercase tracking-wider">
                Solo Practice
              </div>
              <h2 className="font-display text-base sm:text-2xl font-bold text-white mt-0.5 sm:mt-1">
                Normal Mode
              </h2>
              <p className="text-xs sm:text-sm text-slate-400 mt-1.5 leading-relaxed hidden md:block">
                Pick a tech subject, difficulty, and timer. Get instant answer explanations and verified XP.
              </p>
              <p className="text-[11px] text-slate-400 mt-1 leading-snug md:hidden">
                10Q sprint · Instant XP
              </p>
            </div>
          </div>
          <div className="flex items-center justify-between pt-2 md:pt-3 border-t border-white/[0.06] text-[11px] sm:text-xs font-semibold text-cyan-300">
            <span className="truncate">Play Solo</span>
            <ArrowRight className="w-3.5 h-3.5 sm:w-4 sm:h-4 group-hover:translate-x-1 transition-transform shrink-0" />
          </div>
        </button>

        {/* 2. Rank Mode */}
        <button
          type="button"
          onClick={() => {
            arenaAudio.playClick();
            setView('ranked_hub');
          }}
          className={`group relative overflow-hidden text-left glass-panel glass-interactive rounded-2xl md:rounded-3xl p-3.5 sm:p-7 flex flex-col justify-between gap-2 md:gap-5 cursor-pointer active:scale-[0.98] ${
            quota.isLocked
              ? 'border-amber-500/25 hover:border-amber-400/45'
              : 'hover:border-amber-400/45'
          }`}
        >
          {quota.isLocked && (
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 bg-[#070B14]/45 backdrop-blur-[2px] z-[1]"
            />
          )}
          <div className="relative z-10 space-y-2.5 sm:space-y-4">
            <div className="flex items-center justify-between gap-2">
              <div
                className={`w-10 h-10 sm:w-12 sm:h-12 rounded-xl sm:rounded-2xl border flex items-center justify-center shrink-0 ${
                  quota.isLocked
                    ? 'bg-slate-800/80 border-amber-400/35 text-amber-300'
                    : 'bg-amber-500/15 border-amber-400/35 text-amber-400 shadow-[0_0_20px_rgba(245,158,11,0.16)]'
                }`}
              >
                {quota.isLocked ? (
                  <Lock className="w-4 h-4 sm:w-5 sm:h-5" />
                ) : (
                  <Shield className="w-5 h-5 sm:w-6 sm:h-6" />
                )}
              </div>
              <div className="flex flex-col items-end gap-1">
                {renderQuotaDots(true)}
                <span
                  className={`font-mono-num text-[10px] sm:text-xs font-semibold ${
                    quota.isLocked ? 'text-rose-300' : 'text-amber-300'
                  }`}
                >
                  {quota.isLocked
                    ? '0/3 Locked'
                    : `${weeklyRemaining}/${quota.limit} Left`}
                </span>
              </div>
            </div>
            <div>
              <div className="text-[10px] sm:text-xs text-amber-400 font-semibold uppercase tracking-wider">
                Weekly Ladder
              </div>
              <h2 className="font-display text-base sm:text-2xl font-bold text-white mt-0.5 sm:mt-1">
                Rank Mode
              </h2>
              {quota.isLocked ? (
                <p className="font-mono-num text-[11px] sm:text-xs text-amber-300 mt-1.5 flex items-center gap-1.5">
                  <Clock className="w-3.5 h-3.5 shrink-0" />
                  <span>Unlocks in {quota.countdownLabel}</span>
                </p>
              ) : (
                <>
                  <p className="text-xs sm:text-sm text-slate-400 mt-1.5 leading-relaxed hidden md:block">
                    Compete in high-stakes trivia for Weekly, Monthly, and All-Time Rank Points on the live leaderboard.
                  </p>
                  <p className="text-[11px] text-slate-400 mt-1 leading-snug md:hidden">
                    {weeklyRemaining}/{quota.limit} matches left this week
                  </p>
                </>
              )}
            </div>
          </div>
          <div className="relative z-10 flex items-center justify-between pt-2 md:pt-3 border-t border-white/[0.06] text-[11px] sm:text-xs font-semibold text-amber-300">
            <span className="truncate">{quota.isLocked ? 'View Ladder' : 'Ranked Hub'}</span>
            <ArrowRight className="w-3.5 h-3.5 sm:w-4 sm:h-4 group-hover:translate-x-1 transition-transform shrink-0" />
          </div>
        </button>

        {/* 3. Custom Mode */}
        <button
          type="button"
          onClick={() => {
            arenaAudio.playClick();
            setView('custom');
          }}
          className="group text-left glass-panel glass-interactive rounded-2xl md:rounded-3xl p-3.5 sm:p-7 flex flex-col justify-between gap-2 md:gap-5 cursor-pointer hover:border-blue-400/45 active:scale-[0.98]"
        >
          <div className="space-y-2.5 sm:space-y-4">
            <div className="flex items-center justify-between gap-2">
              <div className="w-10 h-10 sm:w-12 sm:h-12 rounded-xl sm:rounded-2xl bg-blue-500/15 border border-blue-400/35 flex items-center justify-center text-blue-400 shadow-[0_0_20px_rgba(59,130,246,0.18)] shrink-0">
                <Swords className="w-5 h-5 sm:w-6 sm:h-6" />
              </div>
              <span className="font-mono-num text-[10px] sm:text-xs text-blue-300 font-medium hidden sm:inline">
                6-Digit Invite
              </span>
            </div>
            <div>
              <div className="text-[10px] sm:text-xs text-blue-400 font-semibold uppercase tracking-wider">
                Live 1v1 Rooms
              </div>
              <h2 className="font-display text-base sm:text-2xl font-bold text-white mt-0.5 sm:mt-1">
                Custom Mode
              </h2>
              <p className="text-xs sm:text-sm text-slate-400 mt-1.5 leading-relaxed hidden md:block">
                Create private rooms with a 6-digit code &amp; invite link, sync questions, and battle friends live.
              </p>
              <p className="text-[11px] text-slate-400 mt-1 leading-snug md:hidden">
                6-char code duels
              </p>
            </div>
          </div>
          <div className="flex items-center justify-between pt-2 md:pt-3 border-t border-white/[0.06] text-[11px] sm:text-xs font-semibold text-blue-300">
            <span className="truncate">Host / Join</span>
            <ArrowRight className="w-3.5 h-3.5 sm:w-4 sm:h-4 group-hover:translate-x-1 transition-transform shrink-0" />
          </div>
        </button>

        {/* 4. Event Mode */}
        <button
          type="button"
          onClick={() => {
            arenaAudio.playClick();
            setView('event');
          }}
          className="group text-left glass-panel glass-interactive rounded-2xl md:rounded-3xl p-3.5 sm:p-7 flex flex-col justify-between gap-2 md:gap-5 cursor-pointer hover:border-emerald-400/45 active:scale-[0.98]"
        >
          <div className="space-y-2.5 sm:space-y-4">
            <div className="flex items-center justify-between gap-2">
              <div className="w-10 h-10 sm:w-12 sm:h-12 rounded-xl sm:rounded-2xl bg-emerald-500/15 border border-emerald-400/35 flex items-center justify-center text-emerald-400 shadow-[0_0_20px_rgba(16,185,129,0.16)] shrink-0">
                <CalendarClock className="w-5 h-5 sm:w-6 sm:h-6" />
              </div>
              <span className="font-mono-num text-[10px] sm:text-xs text-emerald-300 font-medium hidden sm:inline">
                Live Countdowns
              </span>
            </div>
            <div>
              <div className="text-[10px] sm:text-xs text-emerald-400 font-semibold uppercase tracking-wider">
                Tournaments
              </div>
              <h2 className="font-display text-base sm:text-2xl font-bold text-white mt-0.5 sm:mt-1">
                Event Mode
              </h2>
              <p className="text-xs sm:text-sm text-slate-400 mt-1.5 leading-relaxed hidden md:block">
                Join time-limited championship quizzes scheduled by Arena Administrators and climb event podiums.
              </p>
              <p className="text-[11px] text-slate-400 mt-1 leading-snug md:hidden">
                Timed podium events
              </p>
            </div>
          </div>
          <div className="flex items-center justify-between pt-2 md:pt-3 border-t border-white/[0.06] text-[11px] sm:text-xs font-semibold text-emerald-300">
            <span className="truncate">Browse</span>
            <ArrowRight className="w-3.5 h-3.5 sm:w-4 sm:h-4 group-hover:translate-x-1 transition-transform shrink-0" />
          </div>
        </button>
      </div>
      {limitNoticeModal}
    </div>
  );
}
