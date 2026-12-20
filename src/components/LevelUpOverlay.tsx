import { useEffect, useMemo } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { Sparkles, Zap } from 'lucide-react';
import { arenaAudio } from '../lib/audio';

export interface LevelUpEvent {
  fromLevel: number;
  toLevel: number;
  id: number;
}

interface LevelUpOverlayProps {
  event: LevelUpEvent | null;
  onDismiss: () => void;
}

const CONFETTI_COLORS = [
  '#22D3EE', // cyan
  '#3B82F6', // blue
  '#FBBF24', // amber
  '#34D399', // emerald
  '#E0F2FE', // ice white
  '#818CF8', // indigo
];

const AUTO_DISMISS_MS = 2800;

export function LevelUpOverlay({ event, onDismiss }: LevelUpOverlayProps) {
  const prefersReducedMotion = useReducedMotion();

  const particles = useMemo(() => {
    const count = 24;
    return Array.from({ length: count }, (_, idx) => {
      const angle = (Math.PI * 2 * idx) / count + (idx % 2 === 0 ? 0.08 : -0.06);
      const radius = 92 + (idx % 4) * 28;
      const tx = Math.round(Math.cos(angle) * radius);
      const ty = Math.round(Math.sin(angle) * radius - 18);
      const rot = (idx % 2 === 0 ? 1 : -1) * (160 + (idx % 5) * 65);
      const color = CONFETTI_COLORS[idx % CONFETTI_COLORS.length];
      const delayMs = (idx % 6) * 28;
      const isBar = idx % 3 === 0;
      return { idx, tx, ty, rot, color, delayMs, isBar };
    });
  }, []);

  useEffect(() => {
    if (!event) return;
    arenaAudio.playLevelUp();
    const timer = window.setTimeout(onDismiss, AUTO_DISMISS_MS);
    return () => window.clearTimeout(timer);
  }, [event, onDismiss]);

  return (
    <AnimatePresence>
      {event && (
        <motion.div
          key={event.id}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.2 }}
          aria-live="assertive"
          role="status"
          className="fixed inset-0 z-[70] pointer-events-none flex items-center justify-center p-4"
        >
          {/* Subtle radial flash halo (GPU opacity/transform only) */}
          {!prefersReducedMotion && (
            <motion.div
              aria-hidden="true"
              initial={{ opacity: 0, scale: 0.5 }}
              animate={{ opacity: [0, 0.55, 0], scale: [0.5, 1.35, 1.65] }}
              transition={{ duration: 0.95, ease: [0.16, 1, 0.3, 1] }}
              className="absolute w-72 h-72 rounded-full bg-gradient-to-tr from-cyan-500/35 via-blue-500/25 to-amber-400/30"
            />
          )}

          {/* Sleek floating Level-Up card (tap to dismiss) */}
          <motion.button
            type="button"
            onClick={onDismiss}
            initial={
              prefersReducedMotion
                ? { opacity: 0 }
                : { opacity: 0, scale: 0.68, y: 24 }
            }
            animate={
              prefersReducedMotion
                ? { opacity: 1 }
                : { opacity: 1, scale: 1, y: 0 }
            }
            exit={
              prefersReducedMotion
                ? { opacity: 0 }
                : { opacity: 0, scale: 0.88, y: -18 }
            }
            transition={{ type: 'spring', stiffness: 400, damping: 24 }}
            className="pointer-events-auto relative flex flex-col items-center text-center rounded-3xl px-8 py-6 bg-[#0B1221]/92 backdrop-blur-2xl border border-cyan-300/45 shadow-[0_24px_64px_-12px_rgba(6,182,212,0.42),inset_0_1px_0_0_rgba(255,255,255,0.2)] cursor-pointer overflow-hidden max-w-[300px] w-full"
          >
            {/* Shimmer light sweep */}
            {!prefersReducedMotion && (
              <span
                aria-hidden="true"
                className="arena-shimmer-sweep pointer-events-none absolute inset-y-0 left-0 w-24 bg-gradient-to-r from-transparent via-white/25 to-transparent"
              />
            )}

            {/* GPU confetti particle burst anchored behind crest */}
            {!prefersReducedMotion && (
              <div
                aria-hidden="true"
                className="pointer-events-none absolute left-1/2 top-[44%] -translate-x-1/2 -translate-y-1/2"
              >
                {particles.map((p) => (
                  <span
                    key={p.idx}
                    className={`arena-confetti-piece absolute block ${
                      p.isBar ? 'w-1.5 h-3.5 rounded-sm' : 'w-2 h-2 rounded-full'
                    }`}
                    style={
                      {
                        backgroundColor: p.color,
                        animationDelay: `${p.delayMs}ms`,
                        '--tx': `${p.tx}px`,
                        '--ty': `${p.ty}px`,
                        '--rot': `${p.rot}deg`,
                      } as React.CSSProperties
                    }
                  />
                ))}
              </div>
            )}

            {/* Glowing emblem */}
            <div className="relative mb-3 flex items-center justify-center">
              {!prefersReducedMotion && (
                <span
                  aria-hidden="true"
                  className="arena-ring-pulse absolute inset-0 rounded-2xl border-2 border-cyan-400/70"
                />
              )}
              <div className="relative w-16 h-16 rounded-2xl bg-gradient-to-br from-blue-600 via-cyan-500 to-amber-400 p-[2px] shadow-[0_0_28px_rgba(34,211,238,0.45)]">
                <div className="w-full h-full rounded-[14px] bg-[#070B14] flex items-center justify-center">
                  <Sparkles className="w-8 h-8 text-cyan-300" />
                </div>
              </div>
            </div>

            <div className="inline-flex items-center gap-1 text-[11px] font-bold tracking-[0.2em] uppercase text-amber-300">
              <Zap className="w-3.5 h-3.5" />
              <span>Level Up!</span>
            </div>

            <div className="mt-1 font-display text-4xl font-extrabold tracking-tight text-white font-mono-num">
              Lv.{event.toLevel}
            </div>

            <div className="mt-1 text-xs text-slate-300">
              {event.toLevel - event.fromLevel > 1
                ? `Jumped from Level ${event.fromLevel} to ${event.toLevel}`
                : `Reached Level ${event.toLevel} · Keep climbing!`}
            </div>

            <div className="mt-2.5 text-[10px] font-medium text-slate-400 tracking-wide uppercase">
              Tap to dismiss
            </div>

            {/* Auto-dismiss progress line (GPU scaleX only) */}
            <motion.div
              aria-hidden="true"
              initial={{ scaleX: 1 }}
              animate={{ scaleX: 0 }}
              transition={{ duration: AUTO_DISMISS_MS / 1000, ease: 'linear' }}
              style={{ transformOrigin: 'left center' }}
              className="absolute bottom-0 left-0 right-0 h-1 bg-gradient-to-r from-blue-500 via-cyan-400 to-amber-300"
            />
          </motion.button>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
