import { useCallback, useEffect, useRef, useState } from 'react';
import { motion } from 'motion/react';
import {
  CheckCircle2,
  Clock,
  ImageOff,
  RotateCcw,
  Trophy,
  XCircle,
  Zap,
} from 'lucide-react';
import { arenaAudio } from '../lib/audio';
import {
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
  const [matchToken, setMatchToken] = useState<string | null>(null);
  const [initError, setInitError] = useState<string | null>(null);
  const [currentIndex, setCurrentIndex] = useState(0);
  const [answers, setAnswers] = useState<number[]>(() => Array(questions.length).fill(-1));
  const [selectedNow, setSelectedNow] = useState<number | null>(null);
  const [timeLeft, setTimeLeft] = useState(timePerQuestion);
  const [submitting, setSubmitting] = useState(false);
  const [report, setReport] = useState<VerifiedMatchResult | null>(null);
  const [imgFailed, setImgFailed] = useState(false);
  const startedAtRef = useRef(Date.now());
  const answersRef = useRef<number[]>(answers);
  answersRef.current = answers;

  useEffect(() => {
    let active = true;
    startServerMatchSession({ mode, difficulty, questions })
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
  }, [mode, difficulty, questions]);

  const finishMatch = useCallback(
    async (finalAnswers: number[]) => {
      if (!matchToken || submitting || report) return;
      setSubmitting(true);
      const elapsedSec = Math.max(1, Math.round((Date.now() - startedAtRef.current) / 1000));
      try {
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
    ]
  );

  const advanceNext = useCallback(
    (updatedAnswers: number[]) => {
      if (currentIndex + 1 >= questions.length) {
        void finishMatch(updatedAnswers);
      } else {
        setCurrentIndex((prev) => prev + 1);
        setSelectedNow(null);
        setTimeLeft(timePerQuestion);
        setImgFailed(false);
      }
    },
    [currentIndex, questions.length, timePerQuestion, finishMatch]
  );

  // Countdown timer per question
  useEffect(() => {
    if (!matchToken || report || submitting || selectedNow !== null) return;
    if (timeLeft <= 0) {
      const nextAns = [...answersRef.current];
      nextAns[currentIndex] = -1;
      setAnswers(nextAns);
      arenaAudio.playWrong();
      setSelectedNow(-1);
      const t = window.setTimeout(() => advanceNext(nextAns), 900);
      return () => window.clearTimeout(t);
    }

    const timer = window.setTimeout(() => {
      if (timeLeft <= 4) arenaAudio.playTick();
      setTimeLeft((t) => t - 1);
    }, 1000);
    return () => window.clearTimeout(timer);
  }, [matchToken, report, submitting, selectedNow, timeLeft, currentIndex, advanceNext]);

  const handleSelectOption = (idx: number) => {
    if (selectedNow !== null || !matchToken || submitting) return;
    const q = questions[currentIndex];
    const nextAns = [...answers];
    nextAns[currentIndex] = idx;
    setAnswers(nextAns);
    setSelectedNow(idx);

    if (idx === q.correctIndex) {
      arenaAudio.playCorrect();
    } else {
      arenaAudio.playWrong();
    }

    window.setTimeout(() => {
      advanceNext(nextAns);
    }, 1050);
  };

  if (initError) {
    return (
      <div className="max-w-xl mx-auto rounded-2xl bg-[#0D1323] border border-rose-500/30 p-6 text-center space-y-4">
        <h2 className="font-display text-xl font-bold text-white">Match Error</h2>
        <p className="text-sm text-rose-300">{initError}</p>
        <button
          type="button"
          onClick={onExit}
          className="rounded-xl bg-slate-800 hover:bg-slate-700 px-5 py-2.5 text-sm font-semibold text-white min-h-[44px]"
        >
          Back to Modes
        </button>
      </div>
    );
  }

  if (!matchToken) {
    return (
      <div className="max-w-xl mx-auto rounded-2xl bg-[#0D1323] border border-slate-800 p-8 text-center space-y-3">
        <div className="mx-auto w-8 h-8 rounded-full border-2 border-blue-500 border-t-transparent animate-spin" />
        <p className="text-sm text-slate-300">Securing verified match session...</p>
      </div>
    );
  }

  if (report) {
    return (
      <motion.div
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        className="max-w-3xl mx-auto space-y-6"
      >
        {/* Performance Summary */}
        <div className="rounded-2xl bg-[#0D1323] border border-slate-800 p-6 sm:p-8 text-center space-y-5">
          <div className="mx-auto w-14 h-14 rounded-2xl bg-blue-500/15 border border-blue-500/30 flex items-center justify-center text-blue-400">
            <Trophy className="w-7 h-7" />
          </div>
          <div>
            <div className="text-xs text-slate-400 uppercase tracking-wider">{title}</div>
            <h2 className="font-display text-2xl sm:text-3xl font-bold text-white mt-1">
              Match Complete
            </h2>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-left">
            <div className="rounded-xl bg-[#090E1B] border border-slate-800 p-4">
              <div className="text-xs text-slate-400">Score</div>
              <div className="font-mono-num text-2xl font-bold text-white mt-1">
                {report.score}/{report.totalQuestions}
              </div>
            </div>
            <div className="rounded-xl bg-[#090E1B] border border-slate-800 p-4">
              <div className="text-xs text-slate-400">Accuracy</div>
              <div className="font-mono-num text-2xl font-bold text-emerald-400 mt-1">
                {report.accuracy}%
              </div>
            </div>
            <div className="rounded-xl bg-[#090E1B] border border-slate-800 p-4">
              <div className="text-xs text-slate-400">XP Earned</div>
              <div className="font-mono-num text-2xl font-bold text-blue-400 mt-1">
                +{report.xpEarned}
              </div>
            </div>
            <div className="rounded-xl bg-[#090E1B] border border-slate-800 p-4">
              <div className="text-xs text-slate-400">
                {mode === 'ranked' ? 'Rank Points' : 'Time'}
              </div>
              <div className="font-mono-num text-2xl font-bold text-violet-400 mt-1">
                {mode === 'ranked' ? `+${report.rankPointsEarned}` : `${report.timeSpentSec}s`}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap justify-center gap-3 pt-2">
            <button
              type="button"
              onClick={onExit}
              className="inline-flex items-center gap-2 rounded-xl bg-blue-600 hover:bg-blue-500 px-6 py-3 text-sm font-semibold text-white min-h-[46px] cursor-pointer"
            >
              <RotateCcw className="w-4 h-4" />
              Return to Game Modes
            </button>
          </div>
        </div>

        {/* Question-by-Question Review */}
        <div className="rounded-2xl bg-[#0D1323] border border-slate-800 p-5 sm:p-6 space-y-4">
          <h3 className="font-display text-lg font-bold text-white">Answer Breakdown</h3>
          <div className="space-y-3">
            {questions.map((q, i) => {
              const userPick = answers[i];
              const correct = userPick === q.correctIndex;
              return (
                <div
                  key={q.id}
                  className="rounded-xl bg-[#090E1B] border border-slate-800/90 p-4 space-y-2"
                >
                  <div className="flex items-start justify-between gap-3">
                    <span className="text-sm font-medium text-slate-100">
                      {i + 1}. {q.questionText}
                    </span>
                    {correct ? (
                      <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0" />
                    ) : (
                      <XCircle className="w-5 h-5 text-rose-400 shrink-0" />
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
                    <p className="text-xs text-slate-400 pt-1 border-t border-slate-800/70">
                      {q.explanation}
                    </p>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      </motion.div>
    );
  }

  const q = questions[currentIndex];
  const progressPct = Math.round(((currentIndex + 1) / questions.length) * 100);
  const timerPct = Math.round((timeLeft / timePerQuestion) * 100);

  return (
    <div className="max-w-3xl mx-auto space-y-5">
      {/* Top Match HUD */}
      <div className="rounded-2xl bg-[#0D1323] border border-slate-800 p-4 sm:p-5 space-y-3">
        <div className="flex items-center justify-between gap-4">
          <div className="min-w-0">
            <div className="text-xs text-slate-400 truncate">
              {title} · {difficulty.toUpperCase()}
            </div>
            <div className="font-mono-num text-sm font-bold text-white">
              Question {currentIndex + 1} of {questions.length}
            </div>
          </div>

          <div
            className={`flex items-center gap-2 font-mono-num text-lg font-bold px-3.5 py-1.5 rounded-xl border ${
              timeLeft <= 5
                ? 'bg-rose-500/15 border-rose-500/40 text-rose-300'
                : 'bg-[#090E1B] border-slate-800 text-blue-300'
            }`}
          >
            <Clock className="w-4 h-4" />
            <span>{timeLeft}s</span>
          </div>
        </div>

        {/* Question Progress & Timer Bar */}
        <div className="space-y-1.5">
          <div className="h-1.5 w-full rounded-full bg-slate-800 overflow-hidden">
            <div
              className="h-full bg-blue-500 transition-[width] duration-300"
              style={{ width: `${progressPct}%` }}
            />
          </div>
          <div className="h-1 w-full rounded-full bg-slate-900 overflow-hidden">
            <div
              className={`h-full transition-[width] duration-500 ${
                timeLeft <= 5 ? 'bg-rose-500' : 'bg-violet-500'
              }`}
              style={{ width: `${timerPct}%` }}
            />
          </div>
        </div>
      </div>

      {/* Question Card */}
      <motion.div
        key={q.id}
        initial={{ opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.2 }}
        className="rounded-2xl bg-[#0D1323] border border-slate-800 p-5 sm:p-7 space-y-5"
      >
        <div className="flex items-center justify-between text-xs text-slate-400">
          <span>{q.subjectName}</span>
          <span className="inline-flex items-center gap-1 text-blue-300 font-mono-num">
            <Zap className="w-3.5 h-3.5" />+{q.xpValue} XP
          </span>
        </div>

        <h2 className="font-display text-lg sm:text-2xl font-bold text-white leading-snug">
          {q.questionText}
        </h2>

        {q.imageUrl && (
          <div className="rounded-xl overflow-hidden border border-slate-800 bg-[#090E1B] max-h-60 flex items-center justify-center">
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

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
          {q.options.map((opt, idx) => {
            const isPicked = selectedNow === idx;
            const isCorrect = idx === q.correctIndex;
            let stateClasses =
              'bg-[#090E1B] border-slate-800 hover:border-blue-500/60 hover:bg-blue-500/5 text-slate-100';

            if (selectedNow !== null) {
              if (isCorrect) {
                stateClasses =
                  'bg-emerald-500/15 border-emerald-500 text-emerald-200';
              } else if (isPicked) {
                stateClasses = 'bg-rose-500/15 border-rose-500 text-rose-200';
              } else {
                stateClasses = 'bg-[#090E1B] border-slate-800/60 text-slate-500';
              }
            }

            return (
              <button
                key={idx}
                type="button"
                disabled={selectedNow !== null || submitting}
                onClick={() => handleSelectOption(idx)}
                className={`min-h-[56px] w-full text-left rounded-xl border px-4 py-3.5 text-sm font-medium transition-all flex items-center gap-3 cursor-pointer disabled:cursor-default ${stateClasses}`}
              >
                <span className="font-mono-num text-xs font-bold w-7 h-7 rounded-lg bg-slate-800/90 flex items-center justify-center shrink-0">
                  {String.fromCharCode(65 + idx)}
                </span>
                <span className="flex-1">{opt}</span>
              </button>
            );
          })}
        </div>

        {submitting && (
          <div className="text-center text-xs text-blue-300 pt-2">
            Verifying score with Arena server...
          </div>
        )}
      </motion.div>
    </div>
  );
}
