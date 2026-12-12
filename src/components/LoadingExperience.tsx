import { useEffect, useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { arenaAudio } from '../lib/audio';
import { BRAND_LOGO_URL } from '../lib/progression';

interface LoadingExperienceProps {
  onComplete: () => void;
}

export function LoadingExperience({ onComplete }: LoadingExperienceProps) {
  const [stage, setStage] = useState<1 | 2>(1);
  const [progress, setProgress] = useState(0);

  // Stage 1: Completely black screen with "TEAM HIRUSA" for exactly 3 seconds
  useEffect(() => {
    const stageTimer = window.setTimeout(() => {
      setStage(2);
      arenaAudio.playBootReveal();
    }, 3000);

    return () => window.clearTimeout(stageTimer);
  }, []);

  // Stage 2: Animated progress bar then transition to Stage 3 (Login / App)
  useEffect(() => {
    if (stage !== 2) return;
    const start = performance.now();
    const duration = 2200;
    let rafId = 0;

    const tick = (now: number) => {
      const elapsed = now - start;
      const pct = Math.min(100, Math.round((elapsed / duration) * 100));
      setProgress(pct);
      if (pct < 100) {
        rafId = requestAnimationFrame(tick);
      } else {
        window.setTimeout(onComplete, 250);
      }
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [stage, onComplete]);

  return (
    <div className="fixed inset-0 z-50 flex flex-col items-center justify-center overflow-hidden bg-black select-none">
      <AnimatePresence mode="wait">
        {stage === 1 ? (
          <motion.div
            key="stage-1"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.45 }}
            className="flex flex-col items-center justify-center px-6 text-center"
          >
            <motion.h1
              initial={{ opacity: 0, letterSpacing: '0.55em', scale: 0.94 }}
              animate={{ opacity: 1, letterSpacing: '0.32em', scale: 1 }}
              transition={{ duration: 1.1, ease: [0.16, 1, 0.3, 1] }}
              className="font-display text-3xl sm:text-5xl font-extrabold text-white tracking-[0.32em]"
            >
              TEAM HIRUSA
            </motion.h1>
            <motion.div
              initial={{ scaleX: 0, opacity: 0 }}
              animate={{ scaleX: 1, opacity: 1 }}
              transition={{ delay: 0.5, duration: 1.2, ease: [0.16, 1, 0.3, 1] }}
              className="mt-4 h-[2px] w-40 bg-gradient-to-r from-transparent via-blue-500 to-transparent origin-center"
            />
          </motion.div>
        ) : (
          <motion.div
            key="stage-2"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.45 }}
            className="relative flex flex-col items-center justify-center w-full h-full bg-[#070B14] px-6"
          >
            {/* Subtle radial esports backdrop glow */}
            <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_center,rgba(59,130,246,0.16)_0%,rgba(99,102,241,0.08)_35%,transparent_70%)]" />

            <motion.div
              initial={{ scale: 0.86, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              transition={{ duration: 0.55, ease: [0.16, 1, 0.3, 1] }}
              className="relative z-10 flex flex-col items-center text-center max-w-md w-full"
            >
              <div className="relative w-28 h-28 sm:w-32 sm:h-32 rounded-3xl overflow-hidden border border-blue-500/30 shadow-[0_0_45px_rgba(59,130,246,0.28)] bg-[#0D1323]">
                <img
                  src={BRAND_LOGO_URL}
                  alt="TECH QUIZ ARENA Logo"
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover"
                />
              </div>

              <h2 className="mt-6 font-display text-3xl sm:text-4xl font-extrabold tracking-tight text-white">
                TECH QUIZ ARENA
              </h2>
              <p className="mt-2 text-xs sm:text-sm font-medium tracking-[0.18em] text-blue-300/90 uppercase">
                CHALLENGE YOUR MIND. DOMINATE THE ARENA.
              </p>

              {/* Progress bar */}
              <div className="mt-8 w-full max-w-xs space-y-2">
                <div className="h-2 w-full rounded-full bg-slate-800/90 overflow-hidden border border-slate-700/60">
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-blue-500 via-indigo-500 to-violet-500 transition-[width] duration-75"
                    style={{ width: `${progress}%` }}
                  />
                </div>
                <div className="flex items-center justify-between text-xs text-slate-400 font-mono-num">
                  <span>Loading Arena</span>
                  <span>{progress}%</span>
                </div>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
