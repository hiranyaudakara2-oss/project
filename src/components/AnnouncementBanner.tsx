import { useEffect, useRef } from 'react';
import {
  AnimatePresence,
  motion,
  useReducedMotion,
  type PanInfo,
} from 'motion/react';
import { Bell, Gift, Sparkles, Trophy, X } from 'lucide-react';
import { arenaAudio } from '../lib/audio';
import type { ArenaNotification } from '../types/arena';

interface AnnouncementBannerProps {
  notification: ArenaNotification | null;
  onDismiss: () => void;
  onOpen: (notification: ArenaNotification) => void;
}

const AUTO_DISMISS_MS = 6500;

const CATEGORY_META: Record<
  ArenaNotification['category'],
  { label: string; dot: string; accent: string; icon: typeof Bell }
> = {
  event: {
    label: 'Event',
    dot: 'bg-amber-400',
    accent: 'text-amber-300 border-amber-400/35 bg-amber-500/12',
    icon: Trophy,
  },
  reward: {
    label: 'Reward',
    dot: 'bg-emerald-400',
    accent: 'text-emerald-300 border-emerald-400/35 bg-emerald-500/12',
    icon: Gift,
  },
  update: {
    label: 'Update',
    dot: 'bg-blue-400',
    accent: 'text-blue-300 border-blue-400/35 bg-blue-500/12',
    icon: Sparkles,
  },
  announcement: {
    label: 'News',
    dot: 'bg-cyan-400',
    accent: 'text-cyan-300 border-cyan-400/35 bg-cyan-500/12',
    icon: Bell,
  },
};

export function AnnouncementBanner({
  notification,
  onDismiss,
  onOpen,
}: AnnouncementBannerProps) {
  const prefersReducedMotion = useReducedMotion();
  const isDraggingRef = useRef(false);

  useEffect(() => {
    if (!notification) return;
    const timer = window.setTimeout(() => {
      if (!isDraggingRef.current) onDismiss();
    }, AUTO_DISMISS_MS);
    return () => window.clearTimeout(timer);
  }, [notification, onDismiss]);

  const handleDragEnd = (_: MouseEvent | TouchEvent | PointerEvent, info: PanInfo) => {
    isDraggingRef.current = false;
    if (info.offset.y < -36 || info.velocity.y < -280) {
      arenaAudio.playClick();
      onDismiss();
    }
  };

  return (
    <AnimatePresence>
      {notification && (() => {
        const meta = CATEGORY_META[notification.category] || CATEGORY_META.announcement;
        const Icon = meta.icon;
        return (
          <motion.div
            key={notification.id}
            initial={
              prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: -96, scale: 0.96 }
            }
            animate={
              prefersReducedMotion ? { opacity: 1 } : { opacity: 1, y: 0, scale: 1 }
            }
            exit={
              prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: -96, scale: 0.96 }
            }
            transition={{ type: 'spring', stiffness: 360, damping: 28 }}
            drag={prefersReducedMotion ? false : 'y'}
            dragConstraints={{ top: -120, bottom: 0 }}
            dragElastic={{ top: 0.35, bottom: 0.08 }}
            onDragStart={() => {
              isDraggingRef.current = true;
            }}
            onDragEnd={handleDragEnd}
            role="status"
            aria-live="polite"
            className="fixed left-1/2 -translate-x-1/2 z-[60] top-[calc(env(safe-area-inset-top,0px)+62px)] md:top-[76px] w-[calc(100%-24px)] max-w-md touch-pan-x"
          >
            <div className="relative overflow-hidden rounded-2xl bg-[#0B1221]/92 backdrop-blur-2xl border border-cyan-400/35 shadow-[0_18px_42px_-12px_rgba(2,6,23,0.85),0_0_24px_rgba(6,182,212,0.16)] p-3 flex items-start gap-3">
              {/* Tap target opens alerts feed */}
              <button
                type="button"
                onClick={() => {
                  arenaAudio.playClick();
                  onOpen(notification);
                }}
                className="flex-1 min-w-0 flex items-start gap-2.5 text-left cursor-pointer"
              >
                <div
                  className={`relative w-9 h-9 rounded-xl border flex items-center justify-center shrink-0 ${meta.accent}`}
                >
                  <Icon className="w-4 h-4" />
                  <span
                    aria-hidden="true"
                    className={`absolute -top-0.5 -right-0.5 w-2.5 h-2.5 rounded-full ${meta.dot} border border-[#0B1221]`}
                  />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-cyan-300">
                      {meta.label}
                    </span>
                    <span className="text-[10px] text-slate-500">· Swipe up to dismiss</span>
                  </div>
                  <div className="text-xs sm:text-sm font-bold text-white truncate mt-0.5">
                    {notification.title}
                  </div>
                  <p className="text-[11px] sm:text-xs text-slate-300 line-clamp-2 leading-snug mt-0.5">
                    {notification.message}
                  </p>
                </div>
              </button>

              <button
                type="button"
                onClick={() => {
                  arenaAudio.playClick();
                  onDismiss();
                }}
                aria-label="Dismiss announcement"
                className="shrink-0 p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/[0.08] cursor-pointer transition-colors"
              >
                <X className="w-4 h-4" />
              </button>

              {/* Subtle auto-dismiss bar */}
              <motion.div
                aria-hidden="true"
                initial={{ scaleX: 1 }}
                animate={{ scaleX: 0 }}
                transition={{ duration: AUTO_DISMISS_MS / 1000, ease: 'linear' }}
                style={{ transformOrigin: 'left center' }}
                className="absolute bottom-0 left-0 right-0 h-0.5 bg-gradient-to-r from-cyan-400/80 via-blue-400/80 to-transparent pointer-events-none"
              />
            </div>
          </motion.div>
        );
      })()}
    </AnimatePresence>
  );
}
