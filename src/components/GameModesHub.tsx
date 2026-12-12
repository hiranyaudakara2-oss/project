import { useEffect, useState } from 'react';
import {
  CalendarClock,
  Crown,
  Lock,
  Play,
  Shield,
  Swords,
  Zap,
} from 'lucide-react';
import {
  collection,
  onSnapshot,
  query,
  where,
  limit,
} from 'firebase/firestore';
import { useAuth } from '../context/AuthContext';
import { db } from '../lib/firebase';
import { arenaAudio } from '../lib/audio';
import { getRankTier, getWeeklyResetKey } from '../lib/progression';
import type { Difficulty, Question, RankedSeason, Subject, UserPublic } from '../types/arena';
import { QuizPlayer } from './QuizPlayer';
import { CustomMultiplayer } from './CustomMultiplayer';
import { EventModeView } from './EventModeView';

interface GameModesHubProps {
  autoLaunchDaily?: boolean;
  onClearAutoLaunch?: () => void;
}

type ActiveSubView = 'hub' | 'normal_setup' | 'normal_play' | 'ranked_hub' | 'ranked_play' | 'custom' | 'event';

export function GameModesHub({
  autoLaunchDaily,
  onClearAutoLaunch,
}: GameModesHubProps) {
  const { profile, appSettings } = useAuth();
  const [view, setView] = useState<ActiveSubView>('hub');
  const [subjects, setSubjects] = useState<Subject[]>([]);
  const [questions, setQuestions] = useState<Question[]>([]);
  const [seasons, setSeasons] = useState<RankedSeason[]>([]);
  const [rankedTop, setRankedTop] = useState<UserPublic[]>([]);

  // Normal mode config
  const [selectedSubjectId, setSelectedSubjectId] = useState<string>('');
  const [difficulty, setDifficulty] = useState<Difficulty>('medium');
  const [timeLimitSec, setTimeLimitSec] = useState<number>(20);
  const [matchQuestions, setMatchQuestions] = useState<Question[]>([]);
  const [isDailyRun, setIsDailyRun] = useState(false);
  const [modeError, setModeError] = useState<string | null>(null);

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
      query(
        collection(db, 'users'),
        where('isSuspended', '==', false),
        limit(50)
      ),
      (snap) => {
        const sorted = snap.docs
          .map((d) => d.data() as UserPublic)
          .sort((a, b) => b.weeklyRankPoints - a.weeklyRankPoints || b.rankPoints - a.rankPoints)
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
  const rankUnlocked = profile.level >= 3;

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
    if (!rankUnlocked || weeklyRemaining <= 0) return;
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
        <div className="flex items-center justify-between">
          <div>
            <h2 className="font-display text-2xl font-bold text-white">Normal Mode Setup</h2>
            <p className="text-sm text-slate-400">
              10 curated questions · Earn XP based on accuracy &amp; difficulty.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setView('hub')}
            className="rounded-xl border border-slate-800 px-4 py-2 text-xs font-semibold text-slate-300 min-h-[40px] cursor-pointer"
          >
            Back
          </button>
        </div>

        <div className="rounded-2xl bg-[#0D1323] border border-slate-800 p-6 space-y-5">
          {modeError && (
            <div className="rounded-xl bg-rose-500/10 border border-rose-500/30 px-4 py-3 text-xs text-rose-300">
              {modeError}
            </div>
          )}

          <div className="space-y-2">
            <label className="block text-xs font-semibold text-slate-300">Select Subject</label>
            {subjects.length === 0 ? (
              <div className="rounded-xl bg-[#090E1B] border border-slate-800 p-4 text-xs text-slate-400">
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
                    className={`rounded-xl border p-3.5 text-left transition-all cursor-pointer ${
                      selectedSubjectId === s.id
                        ? 'bg-blue-500/15 border-blue-500 text-white'
                        : 'bg-[#090E1B] border-slate-800 text-slate-300 hover:border-slate-700'
                    }`}
                  >
                    <div className="text-sm font-semibold truncate">{s.name}</div>
                    <div className="text-[11px] text-slate-400 mt-0.5 line-clamp-2">
                      {s.description}
                    </div>
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-300 mb-1.5">
                Difficulty
              </label>
              <div className="grid grid-cols-3 gap-2">
                {(['easy', 'medium', 'hard'] as Difficulty[]).map((d) => (
                  <button
                    key={d}
                    type="button"
                    onClick={() => setDifficulty(d)}
                    className={`rounded-xl border py-2.5 text-xs font-semibold capitalize min-h-[42px] cursor-pointer ${
                      difficulty === d
                        ? 'bg-blue-600 border-blue-500 text-white'
                        : 'bg-[#090E1B] border-slate-800 text-slate-300'
                    }`}
                  >
                    {d}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-300 mb-1.5">
                Time per Question
              </label>
              <div className="grid grid-cols-4 gap-2">
                {[10, 15, 20, 30].map((sec) => (
                  <button
                    key={sec}
                    type="button"
                    onClick={() => setTimeLimitSec(sec)}
                    className={`rounded-xl border py-2.5 font-mono-num text-xs font-semibold min-h-[42px] cursor-pointer ${
                      timeLimitSec === sec
                        ? 'bg-indigo-600 border-indigo-500 text-white'
                        : 'bg-[#090E1B] border-slate-800 text-slate-300'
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
            className="w-full min-h-[50px] flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-500 hover:to-indigo-500 text-sm font-semibold text-white cursor-pointer"
          >
            <Play className="w-4 h-4" />
            Start 10-Question Match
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
        <div className="flex items-center justify-between">
          <div>
            <h2 className="font-display text-2xl font-bold text-white">Competitive Rank Mode</h2>
            <p className="text-sm text-slate-400">
              Weekly season ladder · Up to 3 verified ranked matches per week.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setView('hub')}
            className="rounded-xl border border-slate-800 px-4 py-2 text-xs font-semibold text-slate-300 min-h-[40px] cursor-pointer"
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
          <div className="lg:col-span-7 rounded-2xl bg-[#0D1323] border border-slate-800 p-6 space-y-5">
            <div className="flex items-center justify-between border-b border-slate-800 pb-4">
              <div>
                <div className="text-xs text-slate-400">Current Division</div>
                <div className={`font-display text-2xl font-bold ${tier.colorClass}`}>
                  {tier.name}
                </div>
              </div>
              <div className="text-right font-mono-num">
                <div className="text-xs text-slate-400">Weekly Matches Left</div>
                <div className="text-2xl font-bold text-white">{weeklyRemaining} / 3</div>
              </div>
            </div>

            {activeSeason && (
              <div className="rounded-xl bg-[#090E1B] border border-slate-800 p-4 space-y-1">
                <div className="text-xs font-semibold text-blue-300">{activeSeason.title}</div>
                <div className="text-xs text-slate-400">{activeSeason.rewardSummary}</div>
              </div>
            )}

            <div className="grid grid-cols-3 gap-3 text-center">
              <div className="rounded-xl bg-[#090E1B] border border-slate-800 p-3">
                <div className="text-[11px] text-slate-400">Weekly RP</div>
                <div className="font-mono-num text-lg font-bold text-amber-300 mt-1">
                  {profile.weeklyResetKey === currentWeek ? profile.weeklyRankPoints : 0}
                </div>
              </div>
              <div className="rounded-xl bg-[#090E1B] border border-slate-800 p-3">
                <div className="text-[11px] text-slate-400">Monthly RP</div>
                <div className="font-mono-num text-lg font-bold text-blue-300 mt-1">
                  {profile.monthlyRankPoints}
                </div>
              </div>
              <div className="rounded-xl bg-[#090E1B] border border-slate-800 p-3">
                <div className="text-[11px] text-slate-400">All-Time RP</div>
                <div className="font-mono-num text-lg font-bold text-white mt-1">
                  {profile.rankPoints}
                </div>
              </div>
            </div>

            <button
              type="button"
              disabled={weeklyRemaining <= 0}
              onClick={startRankedMatch}
              className="w-full min-h-[50px] flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-amber-500 to-orange-600 hover:from-amber-400 hover:to-orange-500 disabled:opacity-45 text-sm font-bold text-slate-950 cursor-pointer"
            >
              <Crown className="w-4 h-4" />
              {weeklyRemaining > 0
                ? 'Enter Ranked Match (10 Questions · 15s)'
                : 'Weekly Ranked Limit Reached (Resets Next Week)'}
            </button>
          </div>

          {/* Weekly Ranked Preview */}
          <div className="lg:col-span-5 rounded-2xl bg-[#0D1323] border border-slate-800 p-5 space-y-3">
            <h3 className="font-display text-base font-bold text-white">Weekly Top Contenders</h3>
            <div className="space-y-2">
              {rankedTop.map((u, idx) => (
                <div
                  key={u.uid}
                  className="flex items-center justify-between rounded-xl bg-[#090E1B] border border-slate-800 p-3"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span className="font-mono-num text-xs font-bold text-slate-400 w-5">
                      #{idx + 1}
                    </span>
                    <img
                      src={u.avatarUrl}
                      alt={u.displayName}
                      referrerPolicy="no-referrer"
                      className="w-8 h-8 rounded-lg object-cover"
                    />
                    <span className="text-xs font-semibold text-white truncate">
                      {u.displayName}
                    </span>
                  </div>
                  <span className="font-mono-num text-xs font-bold text-amber-300">
                    {u.weeklyRankPoints} RP
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    );
  }

  // --- Main 4 Game Mode Selection Grid ---
  return (
    <div className="space-y-5">
      <div>
        <h1 className="font-display text-2xl font-bold text-white">Select Game Mode</h1>
        <p className="text-sm text-slate-400 mt-0.5">
          Choose your battleground across solo, competitive ranked, live multiplayer, or scheduled events.
        </p>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {/* 1. Normal Mode */}
        <button
          type="button"
          onClick={() => {
            arenaAudio.playClick();
            setView('normal_setup');
          }}
          className="group text-left rounded-2xl bg-[#0D1323] border border-slate-800 hover:border-blue-500/60 p-6 transition-all space-y-4 cursor-pointer"
        >
          <div className="w-12 h-12 rounded-xl bg-blue-500/15 border border-blue-500/30 flex items-center justify-center text-blue-400">
            <Zap className="w-6 h-6" />
          </div>
          <div>
            <div className="text-xs text-blue-400 font-semibold">Solo Training · 10 Questions</div>
            <h2 className="font-display text-xl font-bold text-white mt-1">Normal Mode</h2>
            <p className="text-xs text-slate-400 mt-1.5 leading-relaxed">
              Pick a tech subject, difficulty, and timer. Earn verified XP to level up toward Ranked Arena.
            </p>
          </div>
        </button>

        {/* 2. Rank Mode */}
        <button
          type="button"
          onClick={() => {
            if (!rankUnlocked) return;
            arenaAudio.playClick();
            setView('ranked_hub');
          }}
          className={`text-left rounded-2xl border p-6 transition-all space-y-4 ${
            rankUnlocked
              ? 'bg-[#0D1323] border-slate-800 hover:border-amber-500/60 cursor-pointer'
              : 'bg-[#090E1B] border-slate-800/70 opacity-80 cursor-not-allowed'
          }`}
        >
          <div className="flex items-center justify-between">
            <div
              className={`w-12 h-12 rounded-xl border flex items-center justify-center ${
                rankUnlocked
                  ? 'bg-amber-500/15 border-amber-500/30 text-amber-400'
                  : 'bg-slate-800/70 border-slate-700 text-slate-400'
              }`}
            >
              {rankUnlocked ? <Shield className="w-6 h-6" /> : <Lock className="w-6 h-6" />}
            </div>
            <span className="font-mono-num text-xs text-slate-400">
              {rankUnlocked ? `${weeklyRemaining}/3 Weekly Left` : `Unlocks at Level 3 (Current: ${profile.level})`}
            </span>
          </div>
          <div>
            <div className="text-xs text-amber-400 font-semibold">
              Competitive Weekly Ladder
            </div>
            <h2 className="font-display text-xl font-bold text-white mt-1">Rank Mode</h2>
            <p className="text-xs text-slate-400 mt-1.5 leading-relaxed">
              {rankUnlocked
                ? 'Play up to 3 weekly competitive matches for Weekly, Monthly, and All-Time Rank Points.'
                : 'Reach Level 3 in Normal or Custom matches to unlock official Ranked Seasons.'}
            </p>
          </div>
        </button>

        {/* 3. Custom Mode */}
        <button
          type="button"
          onClick={() => {
            arenaAudio.playClick();
            setView('custom');
          }}
          className="text-left rounded-2xl bg-[#0D1323] border border-slate-800 hover:border-violet-500/60 p-6 transition-all space-y-4 cursor-pointer"
        >
          <div className="w-12 h-12 rounded-xl bg-violet-500/15 border border-violet-500/30 flex items-center justify-center text-violet-400">
            <Swords className="w-6 h-6" />
          </div>
          <div>
            <div className="text-xs text-violet-400 font-semibold">
              Real-Time WebSocket Multiplayer
            </div>
            <h2 className="font-display text-xl font-bold text-white mt-1">Custom Mode</h2>
            <p className="text-xs text-slate-400 mt-1.5 leading-relaxed">
              Host private rooms with a 6-character code, sync questions &amp; countdowns, and battle friends live.
            </p>
          </div>
        </button>

        {/* 4. Event Mode */}
        <button
          type="button"
          onClick={() => {
            arenaAudio.playClick();
            setView('event');
          }}
          className="text-left rounded-2xl bg-[#0D1323] border border-slate-800 hover:border-emerald-500/60 p-6 transition-all space-y-4 cursor-pointer"
        >
          <div className="w-12 h-12 rounded-xl bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center text-emerald-400">
            <CalendarClock className="w-6 h-6" />
          </div>
          <div>
            <div className="text-xs text-emerald-400 font-semibold">
              Scheduled Official Tournaments
            </div>
            <h2 className="font-display text-xl font-bold text-white mt-1">Event Mode</h2>
            <p className="text-xs text-slate-400 mt-1.5 leading-relaxed">
              Join time-limited championship quizzes created by Arena Administrators and climb event podiums.
            </p>
          </div>
        </button>
      </div>
    </div>
  );
}
