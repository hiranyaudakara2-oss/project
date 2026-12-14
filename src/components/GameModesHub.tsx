import { useEffect, useState } from 'react';
import {
  ArrowRight,
  CalendarClock,
  Crown,
  Play,
  Shield,
  Swords,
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
import { db } from '../lib/firebase';
import { arenaAudio } from '../lib/audio';
import { getRankTier, getWeeklyResetKey } from '../lib/progression';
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

  const currentWeek = getWeeklyResetKey();
  const weeklyUsed =
    profile.weeklyResetKey === currentWeek ? profile.weeklyMatchesPlayed : 0;
  const weeklyRemaining = Math.max(0, 3 - weeklyUsed);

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

  const startRankedMatch = () => {
    setModeError(null);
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
      <div className="max-w-2xl mx-auto space-y-5">
        <div className="flex items-center justify-between gap-4">
          <div>
            <h2 className="font-display text-2xl font-bold text-white">Normal Mode Setup</h2>
            <p className="text-sm text-slate-400">
              10 curated questions · Instant explanations &amp; verified XP.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setView('hub')}
            className="rounded-xl glass-panel hover:border-white/20 px-4 py-2 text-xs font-semibold text-slate-300 hover:text-white min-h-[42px] cursor-pointer"
          >
            Back
          </button>
        </div>

        <div className="glass-panel-accent rounded-3xl p-6 space-y-6">
          {modeError && (
            <div className="rounded-xl bg-rose-500/10 border border-rose-500/30 px-4 py-3 text-xs text-rose-300">
              {modeError}
            </div>
          )}

          <div className="space-y-2.5">
            <label className="block text-xs font-semibold uppercase tracking-wider text-slate-300">
              Select Subject
            </label>
            {subjects.length === 0 ? (
              <div className="glass-inset rounded-xl p-4 text-xs text-slate-400">
                No subjects created yet. Sign in as Admin to seed or create subjects.
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                {subjects.map((s) => (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => {
                      arenaAudio.playClick();
                      setSelectedSubjectId(s.id);
                    }}
                    className={`rounded-2xl border p-3.5 text-left transition-all cursor-pointer ${
                      selectedSubjectId === s.id
                        ? 'bg-cyan-500/15 border-cyan-400 text-white shadow-[0_0_20px_rgba(6,182,212,0.16)]'
                        : 'glass-inset text-slate-300 hover:border-white/20'
                    }`}
                  >
                    <div className="text-sm font-semibold truncate">{s.name}</div>
                    <div className="text-[11px] text-slate-400 mt-1 line-clamp-2">
                      {s.description}
                    </div>
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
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
                    className={`rounded-xl border py-2.5 text-xs font-semibold capitalize min-h-[44px] transition-colors cursor-pointer ${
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
                    className={`rounded-xl border py-2.5 font-mono-num text-xs font-semibold min-h-[44px] transition-colors cursor-pointer ${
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

          <button
            type="button"
            onClick={startNormalMatch}
            className="w-full min-h-[50px] flex items-center justify-center gap-2 rounded-xl btn-arena-primary text-sm font-semibold text-white cursor-pointer"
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
      <div className="max-w-4xl mx-auto space-y-5">
        <div className="flex items-center justify-between gap-4">
          <div>
            <h2 className="font-display text-2xl font-bold text-white">Competitive Rank Mode</h2>
            <p className="text-sm text-slate-400">
              Weekly season ladder · Earn RP &amp; climb global divisions.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setView('hub')}
            className="rounded-xl glass-panel hover:border-white/20 px-4 py-2 text-xs font-semibold text-slate-300 hover:text-white min-h-[42px] cursor-pointer"
          >
            Back
          </button>
        </div>

        {modeError && (
          <div className="rounded-xl bg-rose-500/10 border border-rose-500/30 px-4 py-3 text-xs text-rose-300">
            {modeError}
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <div className="lg:col-span-7 glass-panel-accent rounded-3xl p-6 space-y-5">
            <div className="flex items-center justify-between border-b border-white/[0.08] pb-4">
              <div>
                <div className="text-xs text-slate-400">Current Division</div>
                <div className={`font-display text-2xl font-extrabold mt-0.5 ${tier.colorClass}`}>
                  {tier.name}
                </div>
              </div>
              <div className="text-right font-mono-num">
                <div className="text-xs text-slate-400">Weekly Matches Left</div>
                <div className="text-2xl font-bold text-white mt-0.5">{weeklyRemaining} / 3</div>
              </div>
            </div>

            {activeSeason && (
              <div className="glass-inset rounded-2xl p-4 space-y-1">
                <div className="text-xs font-semibold text-cyan-300">{activeSeason.title}</div>
                <div className="text-xs text-slate-400">{activeSeason.rewardSummary}</div>
              </div>
            )}

            <div className="grid grid-cols-3 gap-3 text-center">
              <div className="glass-inset rounded-2xl p-3.5">
                <div className="text-[11px] text-slate-400">Weekly RP</div>
                <div className="font-mono-num text-lg font-bold text-amber-300 mt-1">
                  {profile.weeklyResetKey === currentWeek ? profile.weeklyRankPoints : 0}
                </div>
              </div>
              <div className="glass-inset rounded-2xl p-3.5">
                <div className="text-[11px] text-slate-400">Monthly RP</div>
                <div className="font-mono-num text-lg font-bold text-cyan-300 mt-1">
                  {profile.monthlyRankPoints}
                </div>
              </div>
              <div className="glass-inset rounded-2xl p-3.5">
                <div className="text-[11px] text-slate-400">All-Time RP</div>
                <div className="font-mono-num text-lg font-bold text-white mt-1">
                  {profile.rankPoints}
                </div>
              </div>
            </div>

            <button
              type="button"
              onClick={startRankedMatch}
              className="w-full min-h-[50px] flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-amber-500 to-orange-500 hover:brightness-105 active:scale-[0.985] text-sm font-bold text-slate-950 cursor-pointer shadow-lg shadow-amber-500/20 transition-all"
            >
              <Crown className="w-4 h-4" />
              <span>Enter Ranked Match (10 Questions · 15s)</span>
            </button>
          </div>

          {/* Weekly Ranked Preview */}
          <div className="lg:col-span-5 glass-panel rounded-3xl p-5 sm:p-6 space-y-4">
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
                    className="flex items-center justify-between py-3 first:pt-0 last:pb-0"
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
      </div>
    );
  }

  // --- Main 4 Game Mode Selection Grid ---
  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-2xl sm:text-3xl font-extrabold text-white tracking-tight">
          Select Game Mode
        </h1>
        <p className="text-sm text-slate-400 mt-1">
          Choose your battleground across solo practice, competitive ranked, live 1v1 multiplayer, or scheduled tournaments.
        </p>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 sm:gap-5">
        {/* 1. Normal Mode */}
        <button
          type="button"
          onClick={() => {
            arenaAudio.playClick();
            setView('normal_setup');
          }}
          className="group text-left glass-panel glass-interactive rounded-3xl p-6 sm:p-7 flex flex-col justify-between gap-5 cursor-pointer"
        >
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <div className="w-12 h-12 rounded-2xl bg-cyan-500/15 border border-cyan-400/35 flex items-center justify-center text-cyan-400 shadow-[0_0_20px_rgba(6,182,212,0.18)]">
                <Zap className="w-6 h-6" />
              </div>
              <span className="font-mono-num text-xs text-cyan-300/90 font-medium">
                10 Questions
              </span>
            </div>
            <div>
              <div className="text-xs text-cyan-400 font-semibold uppercase tracking-wider">
                Solo Practice
              </div>
              <h2 className="font-display text-xl sm:text-2xl font-bold text-white mt-1">
                Normal Mode
              </h2>
              <p className="text-xs sm:text-sm text-slate-400 mt-1.5 leading-relaxed">
                Pick a tech subject, difficulty, and timer. Get instant answer explanations and verified XP.
              </p>
            </div>
          </div>
          <div className="flex items-center justify-between pt-3 border-t border-white/[0.06] text-xs font-semibold text-cyan-300">
            <span>Configure Match</span>
            <ArrowRight className="w-4 h-4 group-hover:translate-x-1 transition-transform" />
          </div>
        </button>

        {/* 2. Rank Mode */}
        <button
          type="button"
          onClick={() => {
            arenaAudio.playClick();
            setView('ranked_hub');
          }}
          className="group text-left glass-panel glass-interactive rounded-3xl p-6 sm:p-7 flex flex-col justify-between gap-5 cursor-pointer hover:border-amber-400/45"
        >
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <div className="w-12 h-12 rounded-2xl bg-amber-500/15 border border-amber-400/35 flex items-center justify-center text-amber-400 shadow-[0_0_20px_rgba(245,158,11,0.16)]">
                <Shield className="w-6 h-6" />
              </div>
              <span className="font-mono-num text-xs text-amber-300 font-semibold">
                {weeklyRemaining}/3 Weekly Left
              </span>
            </div>
            <div>
              <div className="text-xs text-amber-400 font-semibold uppercase tracking-wider">
                Competitive Weekly Ladder
              </div>
              <h2 className="font-display text-xl sm:text-2xl font-bold text-white mt-1">
                Rank Mode
              </h2>
              <p className="text-xs sm:text-sm text-slate-400 mt-1.5 leading-relaxed">
                Compete in high-stakes trivia for Weekly, Monthly, and All-Time Rank Points on the live leaderboard.
              </p>
            </div>
          </div>
          <div className="flex items-center justify-between pt-3 border-t border-white/[0.06] text-xs font-semibold text-amber-300">
            <span>Enter Ranked Hub</span>
            <ArrowRight className="w-4 h-4 group-hover:translate-x-1 transition-transform" />
          </div>
        </button>

        {/* 3. Custom Mode */}
        <button
          type="button"
          onClick={() => {
            arenaAudio.playClick();
            setView('custom');
          }}
          className="group text-left glass-panel glass-interactive rounded-3xl p-6 sm:p-7 flex flex-col justify-between gap-5 cursor-pointer hover:border-blue-400/45"
        >
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <div className="w-12 h-12 rounded-2xl bg-blue-500/15 border border-blue-400/35 flex items-center justify-center text-blue-400 shadow-[0_0_20px_rgba(59,130,246,0.18)]">
                <Swords className="w-6 h-6" />
              </div>
              <span className="font-mono-num text-xs text-blue-300 font-medium">
                6-Digit Invite
              </span>
            </div>
            <div>
              <div className="text-xs text-blue-400 font-semibold uppercase tracking-wider">
                Real-Time Cloud 1v1 &amp; Rooms
              </div>
              <h2 className="font-display text-xl sm:text-2xl font-bold text-white mt-1">
                Custom Mode
              </h2>
              <p className="text-xs sm:text-sm text-slate-400 mt-1.5 leading-relaxed">
                Create private rooms with a 6-digit code &amp; invite link, sync questions, and battle friends live.
              </p>
            </div>
          </div>
          <div className="flex items-center justify-between pt-3 border-t border-white/[0.06] text-xs font-semibold text-blue-300">
            <span>Create or Join Room</span>
            <ArrowRight className="w-4 h-4 group-hover:translate-x-1 transition-transform" />
          </div>
        </button>

        {/* 4. Event Mode */}
        <button
          type="button"
          onClick={() => {
            arenaAudio.playClick();
            setView('event');
          }}
          className="group text-left glass-panel glass-interactive rounded-3xl p-6 sm:p-7 flex flex-col justify-between gap-5 cursor-pointer hover:border-emerald-400/45"
        >
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <div className="w-12 h-12 rounded-2xl bg-emerald-500/15 border border-emerald-400/35 flex items-center justify-center text-emerald-400 shadow-[0_0_20px_rgba(16,185,129,0.16)]">
                <CalendarClock className="w-6 h-6" />
              </div>
              <span className="font-mono-num text-xs text-emerald-300 font-medium">
                Live Countdowns
              </span>
            </div>
            <div>
              <div className="text-xs text-emerald-400 font-semibold uppercase tracking-wider">
                Official Tournaments
              </div>
              <h2 className="font-display text-xl sm:text-2xl font-bold text-white mt-1">
                Event Mode
              </h2>
              <p className="text-xs sm:text-sm text-slate-400 mt-1.5 leading-relaxed">
                Join time-limited championship quizzes scheduled by Arena Administrators and climb event podiums.
              </p>
            </div>
          </div>
          <div className="flex items-center justify-between pt-3 border-t border-white/[0.06] text-xs font-semibold text-emerald-300">
            <span>Browse Events</span>
            <ArrowRight className="w-4 h-4 group-hover:translate-x-1 transition-transform" />
          </div>
        </button>
      </div>
    </div>
  );
}
