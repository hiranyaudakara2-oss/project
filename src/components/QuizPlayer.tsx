import { useCallback, useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  CheckCircle2,
  Clock,
  Flame,
  ImageOff,
  RotateCcw,
  Trophy,
  XCircle,
  Zap,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { getAuthoritativeNowMs, syncServerClockOffset } from '../hooks/useServerNow';
import { arenaAudio } from '../lib/audio';
import {
  getStreakBonusForHit,
  startServerMatchSession,
  validateAndPersistMatch,
  type VerifiedMatchResult,
} from '../lib/matchSubmit';
import type { Difficulty, Question, UserPublic } from '../types/arena';

interface QuizPlayerProps {
  mode: 'normal' | 'ranked' | 'event';
  title: string;
  subjectId?: string;
  subjectName?: string;
  difficulty: Difficulty;
  questions: Question[];
  timePerQuestion: number;
  profile: UserPublic;
  isDailyChallenge?: boolean;
  eventId?: string;
  onExit: () => void;
}

export function QuizPlayer({
  mode,
  title,
  subjectId,
  subjectName,
  difficulty,
  questions,
  timePerQuestion,
  profile,
  isDailyChallenge,
  eventId,
  onExit,
}: QuizPlayerProps) {
  const { updateLocalProfile } = useAuth();
  const [matchToken, setMatchToken] = useState<string | null>(null);
  const [initError, setInitError] = useState<string | null>(null);
  const [currentIndex, setCurrentIndex] = useState(0);
  const [answers, setAnswers] = useState<number[]>(() => Array(questions.length).fill(-1));
  const [selectedNow, setSelectedNow] = useState<number | null>(null);
  const [timeLeft, setTimeLeft] = useState(timePerQuestion);
  const [submitting, setSubmitting] = useState(false);
  const [report, setReport] = useState<VerifiedMatchResult | null>(null);
  const [imgFailed, setImgFailed] = useState(false);

  // Live streak & combo tracking
  const [streak, setStreak] = useState(0);
  const [bestStreak, setBestStreak] = useState(0);
  const [lastStreakBonus, setLastStreakBonus] = useState(0);
  const [reportTab, setReportTab] = useState<'summary' | 'breakdown'>('summary');

  const startedAtRef = useRef(Date.now());
  const answersRef = useRef<number[]>(answers);
  answersRef.current = answers;
  const advanceTimerRef = useRef<number | null>(null);

  const clearAdvanceTimer = useCallback(() => {
    if (advanceTimerRef.current !== null) {
      window.clearTimeout(advanceTimerRef.current);
      advanceTimerRef.current = null;
    }
  }, []);

  useEffect(() => {
    return () => clearAdvanceTimer();
  }, [clearAdvanceTimer]);

  useEffect(() => {
    let active = true;
    startServerMatchSession({ mode, difficulty, questions, uid: profile.uid })
      .then((res) => {
        if (active) {
          setMatchToken(res.matchToken);
          startedAtRef.current = Date.now();
        }
      })
      .catch((err) => {
        if (active) {
          setInitError(err instanceof Error ? err.message : 'Unable to start match.');
        }
      });
    return () => {
      active = false;
    };
  }, [mode, difficulty, questions, profile.uid]);

  const finishMatch = useCallback(
    async (finalAnswers: number[]) => {
      if (!matchToken || submitting || report) return;
      setSubmitting(true);
      const elapsedSec = Math.max(1, Math.round((Date.now() - startedAtRef.current) / 1000));
      try {
        await syncServerClockOffset(false);
        const knownUpdatedMs =
          typeof profile.updatedAt?.toMillis === 'function' ? profile.updatedAt.toMillis() : 0;
        const serverNowMs = getAuthoritativeNowMs(knownUpdatedMs);
        const res = await validateAndPersistMatch({
          mode,
          matchToken,
          answers: finalAnswers,
          timeSpentSec: elapsedSec,
          profile,
          subjectId,
          subjectName,
          difficulty,
          isDailyChallenge,
          eventId,
          serverNowMs,
          onGuestProfileUpdate: updateLocalProfile,
        });
        arenaAudio.playVictory();
        setReport(res);
      } catch (err) {
        setInitError(err instanceof Error ? err.message : 'Failed to validate match.');
      } finally {
        setSubmitting(false);
      }
    },
    [
      matchToken,
      submitting,
      report,
      mode,
      profile,
      subjectId,
      subjectName,
      difficulty,
      isDailyChallenge,
      eventId,
      updateLocalProfile,
    ]
  );

  const advanceNext = useCallback(
    (updatedAnswers: number[]) => {
      clearAdvanceTimer();
      if (currentIndex + 1 >= questions.length) {
        void finishMatch(updatedAnswers);
      } else {
        setCurrentIndex((prev) => prev + 1);
        setSelectedNow(null);
        setLastStreakBonus(0);
        setTimeLeft(timePerQuestion);
        setImgFailed(false);
      }
    },
    [clearAdvanceTimer, currentIndex, questions.length, timePerQuestion, finishMatch]
  );

  // Countdown timer per question
  useEffect(() => {
    if (!matchToken || report || submitting || selectedNow !== null) return;
    if (timeLeft <= 0) {
      const nextAns = [...answersRef.current];
      nextAns[currentIndex] = -1;
      setAnswers(nextAns);
      setStreak(0);
      setLastStreakBonus(0);
      arenaAudio.playWrong();
      setSelectedNow(-1);
      clearAdvanceTimer();
      advanceTimerRef.current = window.setTimeout(() => advanceNext(nextAns), 1400);
      return;
    }

    const timer = window.setTimeout(() => {
      if (timeLeft <= 4) arenaAudio.playTick();
      setTimeLeft((t) => t - 1);
    }, 1000);
    return () => window.clearTimeout(timer);
  }, [matchToken, report, submitting, selectedNow, timeLeft, currentIndex, advanceNext, clearAdvanceTimer]);

  const handleSelectOption = useCallback(
    (idx: number) => {
      if (selectedNow !== null || !matchToken || submitting || report) return;
      const q = questions[currentIndex];
      if (!q || idx < 0 || idx >= q.options.length) return;

      const nextAns = [...answersRef.current];
      nextAns[currentIndex] = idx;
      setAnswers(nextAns);
      setSelectedNow(idx);

      if (idx === q.correctIndex) {
        const nextStreak = streak + 1;
        const bonus = getStreakBonusForHit(nextStreak);
        setStreak(nextStreak);
        setBestStreak((prev) => Math.max(prev, nextStreak));
        setLastStreakBonus(bonus);
        if (nextStreak >= 2) {
          arenaAudio.playStreak(nextStreak);
        } else {
          arenaAudio.playCorrect();
        }
      } else {
        setStreak(0);
        setLastStreakBonus(0);
        arenaAudio.playWrong();
      }

      clearAdvanceTimer();
      const delayMs = mode === 'normal' && q.explanation ? 1900 : 1150;
      advanceTimerRef.current = window.setTimeout(() => {
        advanceNext(nextAns);
      }, delayMs);
    },
    [selectedNow, matchToken, submitting, report, questions, currentIndex, streak, mode, clearAdvanceTimer, advanceNext]
  );

  // Desktop keyboard shortcuts: 1-4 to pick an answer, Enter to skip wait immediately
  useEffect(() => {
    if (!matchToken || report || submitting) return;

    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }

      if (selectedNow === null && ['1', '2', '3', '4'].includes(e.key)) {
        e.preventDefault();
        handleSelectOption(Number(e.key) - 1);
      } else if (selectedNow !== null && e.key === 'Enter') {
        e.preventDefault();
        advanceNext(answersRef.current);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [matchToken, report, submitting, selectedNow, handleSelectOption, advanceNext]);

  if (initError) {
    return (
      <div className="max-w-xl mx-auto glass-panel rounded-3xl border-rose-500/35 p-6 text-center space-y-4">
        <h2 className="font-display text-xl font-bold text-white">Match Error</h2>
        <p className="text-sm text-rose-300">{initError}</p>
        <button
          type="button"
          onClick={onExit}
          className="rounded-xl glass-inset hover:border-white/20 px-5 py-2.5 text-sm font-semibold text-white min-h-[44px] cursor-pointer"
        >
          Back to Modes
        </button>
      </div>
    );
  }

  if (!matchToken) {
    return (
      <div className="max-w-xl mx-auto glass-panel-accent rounded-3xl p-8 text-center space-y-3">
        <div className="mx-auto w-8 h-8 rounded-full border-2 border-cyan-400 border-t-transparent animate-spin" />
        <p className="text-sm text-slate-300">Initializing verified match...</p>
      </div>
    );
  }

  if (report) {
    return (
      <motion.div
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.35, ease: [0.16, 1, 0.3, 1] }}
        className="h-full flex flex-col min-h-0 max-w-3xl mx-auto gap-3 md:h-auto md:block md:space-y-6"
      >
        {/* Mobile segmented tabs for Summary vs Answer Breakdown */}
        <div
          role="tablist"
          aria-label="Match report sections"
          className="md:hidden shrink-0 grid grid-cols-2 gap-1 p-1 rounded-2xl glass-panel"
        >
          {(
            [
              { id: 'summary', label: 'Summary' },
              { id: 'breakdown', label: `Breakdown (${questions.length})` },
            ] as const
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={reportTab === t.id}
              onClick={() => {
                arenaAudio.playClick();
                setReportTab(t.id);
              }}
              className={`min-h-[40px] rounded-xl text-xs font-semibold transition-all cursor-pointer ${
                reportTab === t.id ? 'btn-arena-primary text-white' : 'text-slate-400'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        <div className="flex-1 min-h-0 scroll-inner md:overflow-visible space-y-4 md:space-y-6">
          <div
            className={`glass-panel-accent rounded-2xl md:rounded-3xl p-5 sm:p-8 text-center space-y-4 md:space-y-5 ${
              reportTab === 'summary' ? 'block' : 'hidden md:block'
            }`}
          >
            <motion.div
              initial={{ scale: 0.8, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              transition={{ type: 'spring', stiffness: 320, damping: 20 }}
              className="mx-auto w-12 h-12 sm:w-14 sm:h-14 rounded-2xl bg-cyan-500/15 border border-cyan-400/35 flex items-center justify-center text-cyan-400 shadow-[0_0_24px_rgba(6,182,212,0.22)]"
            >
              <Trophy className="w-6 h-6 sm:w-7 sm:h-7" />
            </motion.div>
            <div>
              <div className="text-[11px] sm:text-xs text-slate-400 uppercase tracking-wider">{title}</div>
              <h2 className="font-display text-xl sm:text-3xl font-extrabold text-white mt-1">
                Match Complete
              </h2>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 sm:gap-3 text-left">
              <div className="glass-inset rounded-2xl p-3.5 sm:p-4">
                <div className="text-[11px] sm:text-xs text-slate-400">Score</div>
                <div className="font-mono-num text-xl sm:text-2xl font-bold text-white mt-1">
                  {report.score}/{report.totalQuestions}
                </div>
              </div>
              <div className="glass-inset rounded-2xl p-3.5 sm:p-4">
                <div className="text-[11px] sm:text-xs text-slate-400">Accuracy</div>
                <div className="font-mono-num text-xl sm:text-2xl font-bold text-emerald-400 mt-1">
                  {report.accuracy}%
                </div>
              </div>
              <div className="glass-inset rounded-2xl p-3.5 sm:p-4">
                <div className="text-[11px] sm:text-xs text-slate-400">XP Earned</div>
                <div className="font-mono-num text-xl sm:text-2xl font-bold text-cyan-400 mt-1">
                  +{report.xpEarned}
                </div>
                {report.streakBonusXp > 0 && (
                  <div className="text-[10px] sm:text-[11px] font-mono-num text-amber-300 mt-0.5">
                    incl. +{report.streakBonusXp} streak XP
                  </div>
                )}
              </div>
              <div className="glass-inset rounded-2xl p-3.5 sm:p-4">
                <div className="text-[11px] sm:text-xs text-slate-400">
                  {mode === 'ranked' ? 'Rank Points' : 'Best Streak'}
                </div>
                <div className="font-mono-num text-xl sm:text-2xl font-bold text-amber-300 mt-1 flex items-center gap-1.5">
                  {mode === 'ranked' ? (
                    <span className="text-blue-400">+{report.rankPointsEarned}</span>
                  ) : (
                    <>
                      <Flame className="w-5 h-5 text-amber-400" />
                      <span>{Math.max(report.bestStreak, bestStreak)}x</span>
                    </>
                  )}
                </div>
                {mode === 'ranked' && report.bestStreak >= 2 && (
                  <div className="text-[10px] sm:text-[11px] font-mono-num text-amber-300 mt-0.5">
                    Best streak: {report.bestStreak}x
                  </div>
                )}
              </div>
            </div>

            <div className="flex flex-wrap justify-center gap-3 pt-1">
              <button
                type="button"
                onClick={onExit}
                className="w-full sm:w-auto inline-flex items-center justify-center gap-2 rounded-xl btn-arena-primary px-6 py-3 text-sm font-semibold text-white min-h-[48px] cursor-pointer"
              >
                <RotateCcw className="w-4 h-4" />
                <span>Return to Game Modes</span>
              </button>
            </div>
          </div>

          <div
            className={`glass-panel rounded-2xl md:rounded-3xl p-4 sm:p-6 space-y-3 md:space-y-4 ${
              reportTab === 'breakdown' ? 'block' : 'hidden md:block'
            }`}
          >
            <h3 className="font-display text-base sm:text-lg font-bold text-white">Answer Breakdown</h3>
            <div className="divide-y divide-white/[0.06]">
              {questions.map((q, i) => {
                const userPick = answers[i];
                const correct = userPick === q.correctIndex;
                return (
                  <div key={q.id} className="py-3.5 sm:py-4 first:pt-0 last:pb-0 space-y-1.5 sm:space-y-2">
                    <div className="flex items-start justify-between gap-3">
                      <span className="text-xs sm:text-sm font-semibold text-slate-100">
                        {i + 1}. {q.questionText}
                      </span>
                      {correct ? (
                        <CheckCircle2 className="w-4 h-4 sm:w-5 sm:h-5 text-emerald-400 shrink-0" />
                      ) : (
                        <XCircle className="w-4 h-4 sm:w-5 sm:h-5 text-rose-400 shrink-0" />
                      )}
                    </div>
                    <div className="text-xs text-slate-400 flex flex-wrap gap-x-4 gap-y-1">
                      <span>
                        Your answer:{' '}
                        <strong className={correct ? 'text-emerald-400' : 'text-rose-400'}>
                          {userPick >= 0 ? q.options[userPick] : 'Timed out'}
                        </strong>
                      </span>
                      {!correct && (
                        <span>
                          Correct:{' '}
                          <strong className="text-emerald-400">{q.options[q.correctIndex]}</strong>
                        </span>
                      )}
                    </div>
                    {q.explanation && (
                      <p className="text-xs text-slate-400 leading-relaxed">{q.explanation}</p>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </motion.div>
    );
  }

  const q = questions[currentIndex];
  const progressPct = Math.round(((currentIndex + 1) / questions.length) * 100);
  const timerPct = Math.round((timeLeft / timePerQuestion) * 100);
  const streakStyle =
    streak >= 5
      ? 'bg-amber-500/20 border-amber-400/55 text-amber-200 shadow-[0_0_20px_rgba(245,158,11,0.28)]'
      : streak >= 3
        ? 'bg-blue-500/20 border-blue-400/55 text-blue-200 shadow-[0_0_18px_rgba(59,130,246,0.25)]'
        : 'bg-cyan-500/18 border-cyan-400/45 text-cyan-200 shadow-[0_0_14px_rgba(6,182,212,0.22)]';

  return (
    <div className="h-full flex flex-col min-h-0 max-w-3xl mx-auto gap-2.5 md:h-auto md:block md:space-y-5">
      {/* Top Match HUD */}
      <div className="shrink-0 glass-panel-accent rounded-2xl md:rounded-3xl p-3.5 sm:p-5 space-y-2.5 md:space-y-3.5">
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="text-xs text-slate-400 truncate">
              {title} · {difficulty.toUpperCase()}
            </div>
            <div className="font-mono-num text-sm sm:text-base font-bold text-white mt-0.5 flex items-center gap-2.5 flex-wrap">
              <span>
                Question {currentIndex + 1} of {questions.length}
              </span>
              <AnimatePresence mode="popLayout">
                {streak >= 2 && (
                  <motion.span
                    key={`streak-${streak}`}
                    initial={{ scale: 0.65, opacity: 0, y: 4 }}
                    animate={{ scale: 1, opacity: 1, y: 0 }}
                    exit={{ scale: 0.75, opacity: 0 }}
                    transition={{ type: 'spring', stiffness: 460, damping: 22 }}
                    className={`inline-flex items-center gap-1 rounded-lg border px-2 py-0.5 text-xs font-bold ${streakStyle}`}
                  >
                    <Flame className="w-3.5 h-3.5" />
                    <span>{streak}x Streak</span>
                  </motion.span>
                )}
              </AnimatePresence>
            </div>
          </div>

          <motion.div
            animate={timeLeft <= 5 && selectedNow === null ? { scale: [1, 1.06, 1] } : { scale: 1 }}
            transition={{ duration: 0.45, repeat: timeLeft <= 5 && selectedNow === null ? Infinity : 0 }}
            className={`flex items-center gap-2 font-mono-num text-lg font-bold px-3.5 py-1.5 rounded-xl border transition-colors shrink-0 ${
              timeLeft <= 5
                ? 'bg-rose-500/18 border-rose-500/50 text-rose-300 shadow-[0_0_16px_rgba(244,63,94,0.25)]'
                : 'glass-inset border-cyan-400/30 text-cyan-300'
            }`}
          >
            <Clock className="w-4 h-4" />
            <span>{timeLeft}s</span>
          </motion.div>
        </div>

        <div className="space-y-1.5">
          <div className="h-1.5 w-full rounded-full glass-inset overflow-hidden">
            <motion.div
              className="h-full bg-gradient-to-r from-blue-500 to-cyan-400"
              initial={false}
              animate={{ width: `${progressPct}%` }}
              transition={{ duration: 0.35, ease: [0.16, 1, 0.3, 1] }}
            />
          </div>
          <div className="h-1 w-full rounded-full bg-slate-900/90 overflow-hidden">
            <div
              className={`h-full transition-[width] duration-500 ${
                timeLeft <= 5 ? 'bg-rose-500 animate-pulse' : 'bg-cyan-400'
              }`}
              style={{ width: `${timerPct}%` }}
            />
          </div>
        </div>
      </div>

      {/* Question Card */}
      <AnimatePresence mode="wait">
        <motion.div
          key={q.id}
          initial={{ opacity: 0, y: 12, scale: 0.99 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: -8, scale: 0.99 }}
          transition={{ duration: 0.24, ease: [0.16, 1, 0.3, 1] }}
          className="flex-1 min-h-0 scroll-inner md:overflow-visible glass-panel-accent rounded-2xl md:rounded-3xl p-4 sm:p-7 space-y-3.5 md:space-y-5"
        >
          <div className="flex items-center justify-between gap-3 text-xs text-slate-400">
            <span className="font-medium text-slate-300">{q.subjectName}</span>
            <div className="flex items-center gap-2.5">
              <AnimatePresence>
                {selectedNow !== null && lastStreakBonus > 0 && (
                  <motion.span
                    initial={{ opacity: 0, x: 8, scale: 0.85 }}
                    animate={{ opacity: 1, x: 0, scale: 1 }}
                    exit={{ opacity: 0 }}
                    transition={{ type: 'spring', stiffness: 420, damping: 24 }}
                    className="inline-flex items-center gap-1 rounded-lg bg-amber-500/18 border border-amber-400/45 px-2 py-0.5 text-amber-200 font-mono-num font-bold"
                  >
                    <Flame className="w-3 h-3 text-amber-400" />+{lastStreakBonus} Combo XP
                  </motion.span>
                )}
              </AnimatePresence>
              <span className="inline-flex items-center gap-1 text-cyan-300 font-mono-num font-semibold">
                <Zap className="w-3.5 h-3.5" />+{q.xpValue} XP
              </span>
            </div>
          </div>

          <h2 className="font-display text-lg sm:text-2xl font-bold text-white leading-snug">
            {q.questionText}
          </h2>

          {q.imageUrl && (
            <div className="rounded-2xl overflow-hidden glass-inset max-h-60 flex items-center justify-center">
              {!imgFailed ? (
                <img
                  src={q.imageUrl}
                  alt="Question visual"
                  referrerPolicy="no-referrer"
                  onError={() => setImgFailed(true)}
                  className="max-h-60 w-auto object-contain"
                />
              ) : (
                <div className="p-6 flex items-center gap-2 text-xs text-slate-500">
                  <ImageOff className="w-4 h-4" />
                  <span>Question image unavailable</span>
                </div>
              )}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 md:gap-3 pt-0.5 md:pt-1">
            {q.options.map((opt, idx) => {
              const isPicked = selectedNow === idx;
              const isCorrect = idx === q.correctIndex;
              let stateClasses =
                'glass-inset hover:border-cyan-400/55 hover:bg-cyan-500/[0.06] text-slate-100';

              if (selectedNow !== null) {
                if (isCorrect) {
                  stateClasses =
                    'bg-emerald-500/15 border-emerald-400 text-emerald-100 shadow-[0_0_20px_rgba(16,185,129,0.2)]';
                } else if (isPicked) {
                  stateClasses =
                    'bg-rose-500/15 border-rose-400 text-rose-100 shadow-[0_0_18px_rgba(244,63,94,0.18)]';
                } else {
                  stateClasses = 'glass-inset opacity-45 text-slate-500';
                }
              }

              return (
                <motion.button
                  key={idx}
                  type="button"
                  whileTap={selectedNow === null && !submitting ? { scale: 0.985 } : undefined}
                  animate={
                    selectedNow !== null && isPicked
                      ? isCorrect
                        ? { scale: [1, 1.02, 1] }
                        : { x: [0, -5, 5, -3, 0] }
                      : undefined
                  }
                  transition={{ duration: 0.28 }}
                  disabled={selectedNow !== null || submitting}
                  onClick={() => handleSelectOption(idx)}
                  className={`min-h-[50px] sm:min-h-[58px] w-full text-left rounded-2xl border px-3.5 sm:px-4 py-2.5 sm:py-3.5 text-xs sm:text-sm font-medium transition-colors flex items-center gap-2.5 sm:gap-3 cursor-pointer disabled:cursor-default ${stateClasses}`}
                >
                  <span className="font-mono-num text-xs font-bold w-7 h-7 sm:w-8 sm:h-8 rounded-xl bg-white/[0.06] border border-white/[0.08] flex items-center justify-center shrink-0">
                    {String.fromCharCode(65 + idx)}
                  </span>
                  <span className="flex-1 leading-snug">{opt}</span>
                  {selectedNow === null && (
                    <kbd className="hidden lg:inline-flex items-center justify-center w-6 h-6 rounded-md bg-white/[0.04] border border-white/[0.1] font-mono-num text-[10px] font-semibold text-slate-400 shrink-0">
                      {idx + 1}
                    </kbd>
                  )}
                  {selectedNow !== null && isCorrect && (
                    <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0" />
                  )}
                  {selectedNow !== null && isPicked && !isCorrect && (
                    <XCircle className="w-5 h-5 text-rose-400 shrink-0" />
                  )}
                </motion.button>
              );
            })}
          </div>

          {/* Instant answer validation + explanation */}
          <AnimatePresence>
            {selectedNow !== null && q.explanation && (
              <motion.div
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.2 }}
                className="rounded-2xl bg-cyan-500/10 border border-cyan-400/30 px-4 py-3.5 text-xs text-cyan-100 leading-relaxed"
              >
                <strong className="text-cyan-300">Explanation: </strong>
                {q.explanation}
              </motion.div>
            )}
          </AnimatePresence>

          {/* Desktop keyboard shortcut hint */}
          <div className="hidden lg:flex items-center justify-between pt-1 text-[11px] text-slate-500">
            <span>
              {selectedNow === null ? (
                <>
                  Press <kbd className="px-1.5 py-0.5 rounded bg-white/[0.05] border border-white/[0.1] font-mono-num text-slate-300">1</kbd>–<kbd className="px-1.5 py-0.5 rounded bg-white/[0.05] border border-white/[0.1] font-mono-num text-slate-300">4</kbd> to lock in your answer
                </>
              ) : (
                <>
                  Press <kbd className="px-1.5 py-0.5 rounded bg-white/[0.05] border border-white/[0.1] font-mono-num text-slate-300">Enter</kbd> to continue immediately
                </>
              )}
            </span>
            {streak === 1 && selectedNow !== null && answers[currentIndex] === q.correctIndex && (
              <span className="text-cyan-400/90 font-medium">1 more right to ignite a streak!</span>
            )}
          </div>

          {submitting && (
            <div className="text-center text-xs text-cyan-300 pt-2">
              Syncing verified score to leaderboard...
            </div>
          )}
        </motion.div>
      </AnimatePresence>
    </div>
  );
}
