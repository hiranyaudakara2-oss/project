import { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { AlertTriangle, RotateCcw, X } from 'lucide-react';
import { arenaAudio } from '../lib/audio';
import type { RankResetScope } from '../lib/adminRankReset';

interface ResetRanksSheetProps {
  open: boolean;
  playerCount: number;
  resetting: boolean;
  defaultScope?: RankResetScope;
  onClose: () => void;
  onConfirm: (scope: RankResetScope) => Promise<void>;
}

export function ResetRanksSheet({
  open,
  playerCount,
  resetting,
  defaultScope = 'ranked_only',
  onClose,
  onConfirm,
}: ResetRanksSheetProps) {
  const [scope, setScope] = useState<RankResetScope>(defaultScope);
  const [acknowledged, setAcknowledged] = useState(false);

  useEffect(() => {
    if (open) {
      setScope(defaultScope);
      setAcknowledged(false);
    }
  }, [open, defaultScope]);

  const handleClose = () => {
    if (resetting) return;
    setAcknowledged(false);
    onClose();
  };

  const handleConfirm = async () => {
    if (!acknowledged || resetting) return;
    arenaAudio.playClick();
    await onConfirm(scope);
    setAcknowledged(false);
  };

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          onClick={handleClose}
          className="fixed inset-0 z-50 flex items-end md:items-center justify-center bg-black/78 backdrop-blur-md md:p-4"
        >
          <motion.div
            initial={{ y: '100%', opacity: 0.9 }}
            animate={{ y: 0, opacity: 1 }}
            exit={{ y: '100%', opacity: 0.9 }}
            transition={{ type: 'spring', stiffness: 360, damping: 34 }}
            onClick={(e) => e.stopPropagation()}
            role="dialog"
            aria-modal="true"
            aria-labelledby="reset-ranks-title"
            className="w-full max-w-md max-h-[86dvh] flex flex-col glass-panel-accent border-rose-500/40 rounded-t-3xl md:rounded-3xl p-5 pb-safe md:p-6 space-y-4 shadow-[0_-12px_40px_rgba(244,63,94,0.18)]"
          >
            <div
              aria-hidden="true"
              className="md:hidden mx-auto w-10 h-1 rounded-full bg-white/20 shrink-0 -mt-1"
            />

            <div className="flex items-start justify-between gap-3 shrink-0">
              <div className="flex items-center gap-3">
                <div className="w-11 h-11 rounded-2xl bg-rose-500/15 border border-rose-500/40 flex items-center justify-center text-rose-400 shrink-0">
                  <AlertTriangle className="w-5 h-5" />
                </div>
                <div>
                  <h3
                    id="reset-ranks-title"
                    className="font-display text-lg font-bold text-white"
                  >
                    Confirm Rank Reset
                  </h3>
                  <p className="text-xs text-rose-300/90">
                    Destructive action · {playerCount} player{playerCount === 1 ? '' : 's'} affected
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={handleClose}
                disabled={resetting}
                aria-label="Close confirmation dialog"
                className="p-2 rounded-xl text-slate-400 hover:text-white hover:bg-white/[0.06] cursor-pointer disabled:opacity-50"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex-1 min-h-0 scroll-inner space-y-3.5">
              <div className="grid grid-cols-2 gap-1.5 p-1 rounded-2xl bg-[#070B14]/80 border border-white/[0.08]">
                <button
                  type="button"
                  disabled={resetting}
                  onClick={() => {
                    arenaAudio.playClick();
                    setScope('ranked_only');
                  }}
                  className={`min-h-[42px] rounded-xl text-xs font-semibold transition-all cursor-pointer ${
                    scope === 'ranked_only'
                      ? 'bg-amber-500/20 border border-amber-400/50 text-amber-200'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  Ranked RP Only
                </button>
                <button
                  type="button"
                  disabled={resetting}
                  onClick={() => {
                    arenaAudio.playClick();
                    setScope('full');
                  }}
                  className={`min-h-[42px] rounded-xl text-xs font-semibold transition-all cursor-pointer ${
                    scope === 'full'
                      ? 'bg-rose-500/25 border border-rose-400/55 text-rose-200'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  Full Reset (All)
                </button>
              </div>

              <div className="rounded-2xl bg-rose-500/[0.07] border border-rose-500/25 p-3.5 text-xs text-slate-200 leading-relaxed space-y-1.5">
                {scope === 'ranked_only' ? (
                  <>
                    <div className="font-semibold text-amber-300">
                      Resets competitive rankings for all players:
                    </div>
                    <p className="text-slate-300">
                      Sets All-Time, Weekly, and Monthly Rank Points (RP) and weekly match counters back to 0. Player XP, Level, Accuracy, and Match History stay intact.
                    </p>
                  </>
                ) : (
                  <>
                    <div className="font-semibold text-rose-300">
                      Resets all rankings, scores, XP, and streaks:
                    </div>
                    <p className="text-slate-300">
                      Resets Rank Points (RP), XP, Level (to 1), Games Played/Won, Accuracy, Custom/Event Wins, and Daily Streaks for every player across the live leaderboard.
                    </p>
                  </>
                )}
              </div>

              <label className="flex items-start gap-2.5 rounded-2xl bg-[#070B14]/70 border border-white/[0.08] p-3 cursor-pointer">
                <input
                  type="checkbox"
                  checked={acknowledged}
                  disabled={resetting}
                  onChange={(e) => setAcknowledged(e.target.checked)}
                  className="mt-0.5 w-4 h-4 accent-rose-500 shrink-0"
                />
                <span className="text-xs text-slate-300 leading-snug">
                  I understand this immediately updates the live leaderboard and cannot be undone.
                </span>
              </label>
            </div>

            <div className="shrink-0 grid grid-cols-2 gap-2.5 pt-1">
              <button
                type="button"
                disabled={resetting}
                onClick={handleClose}
                className="min-h-[46px] rounded-xl glass-inset hover:border-white/20 text-sm font-semibold text-slate-200 cursor-pointer disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={!acknowledged || resetting}
                onClick={() => void handleConfirm()}
                className="min-h-[46px] inline-flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-rose-600 to-red-600 hover:from-rose-500 hover:to-red-500 text-sm font-semibold text-white shadow-[0_6px_20px_-4px_rgba(244,63,94,0.6)] cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed transition-all active:scale-[0.98]"
              >
                <RotateCcw className={`w-4 h-4 ${resetting ? 'animate-spin' : ''}`} />
                <span>{resetting ? 'Resetting...' : 'Reset Ranks'}</span>
              </button>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
