import { useState } from 'react';
import { Download, Smartphone, WifiOff, X } from 'lucide-react';
import { useOnlineStatus, usePWAInstall } from '../hooks/usePWAInstall';

export function PWAInstallButton({ compact = false }: { compact?: boolean }) {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);

  if (isInstalled) return null;

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={() => void install()}
        className={`inline-flex items-center justify-center gap-2 rounded-xl btn-arena-primary text-xs font-semibold text-white whitespace-nowrap shrink-0 cursor-pointer ${
          compact ? 'px-3 py-2 min-h-[38px]' : 'px-4 py-2.5 min-h-[44px]'
        }`}
      >
        <Download className="w-4 h-4" />
        <span>Install App</span>
      </button>
    );
  }

  return (
    <>
      <button
        type="button"
        onClick={() => setShowGuide(true)}
        className={`inline-flex items-center justify-center gap-2 rounded-xl glass-panel hover:border-cyan-400/45 text-xs font-semibold text-slate-200 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
          compact ? 'px-3 py-2 min-h-[38px]' : 'px-4 py-2.5 min-h-[44px]'
        }`}
      >
        <Smartphone className="w-4 h-4 text-cyan-400" />
        <span>{isIOS ? 'Install on iOS' : 'Install App'}</span>
      </button>

      {showGuide && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-md p-4">
          <div className="w-full max-w-sm glass-panel-accent rounded-3xl p-6 space-y-4">
            <h3 className="font-display text-lg font-bold text-white">
              Install TECH QUIZ ARENA
            </h3>
            {isIOS ? (
              <p className="text-sm text-slate-300 leading-relaxed">
                1. Tap the <strong>Share</strong> icon in your Safari toolbar.
                <br />
                2. Scroll down and select <strong>Add to Home Screen</strong>.
                <br />
                3. Launch from your home screen for full-screen standalone play.
              </p>
            ) : (
              <p className="text-sm text-slate-300 leading-relaxed">
                Open your browser menu and select <strong>Install App</strong> or{' '}
                <strong>Add to Home Screen</strong> to install TECH QUIZ ARENA as a standalone app.
              </p>
            )}
            <button
              type="button"
              onClick={() => setShowGuide(false)}
              className="w-full min-h-[44px] rounded-xl btn-arena-primary text-sm font-semibold text-white cursor-pointer"
            >
              Got It
            </button>
          </div>
        </div>
      )}
    </>
  );
}

export function PWAInstallBanner() {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [dismissed, setDismissed] = useState(false);
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled || dismissed) return null;
  if (!isInstallable && !isIOS) return null;

  return (
    <>
      <div className="md:hidden glass-panel-accent rounded-2xl p-3.5 flex items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-blue-600/30 to-cyan-500/20 border border-cyan-400/40 flex items-center justify-center text-cyan-300 shrink-0">
            <Smartphone className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <div className="text-xs font-bold text-white truncate">
              Install TECH QUIZ ARENA
            </div>
            <div className="text-[11px] text-slate-400 truncate">
              Add to Home Screen for full-screen play
            </div>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => {
              if (isInstallable) {
                void install();
              } else {
                setShowIOSGuide(true);
              }
            }}
            className="rounded-xl btn-arena-primary px-3.5 py-2 text-xs font-semibold text-white min-h-[40px] cursor-pointer"
          >
            {isInstallable ? 'Install' : 'How to Add'}
          </button>
          <button
            type="button"
            aria-label="Dismiss install banner"
            onClick={() => setDismissed(true)}
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-slate-400 hover:text-white cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {showIOSGuide && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-md p-4">
          <div className="w-full max-w-sm glass-panel-accent rounded-3xl p-6 space-y-4">
            <h3 className="font-display text-lg font-bold text-white">
              Add to Home Screen (iOS)
            </h3>
            <p className="text-sm text-slate-300 leading-relaxed">
              1. Tap the <strong>Share</strong> icon in Safari.
              <br />
              2. Select <strong>Add to Home Screen</strong>.
              <br />
              3. Open TECH QUIZ ARENA from your home screen in standalone mode.
            </p>
            <button
              type="button"
              onClick={() => setShowIOSGuide(false)}
              className="w-full min-h-[44px] rounded-xl btn-arena-primary text-sm font-semibold text-white cursor-pointer"
            >
              Done
            </button>
          </div>
        </div>
      )}
    </>
  );
}

export function OfflineIndicator() {
  const isOnline = useOnlineStatus();
  if (isOnline) return null;

  return (
    <div className="fixed bottom-20 md:bottom-4 left-4 z-50 flex items-center gap-2 rounded-xl bg-amber-500/95 px-3.5 py-2 text-xs font-semibold text-slate-950 shadow-lg">
      <WifiOff className="w-4 h-4" />
      <span>Offline Mode — Cached data active</span>
    </div>
  );
}
