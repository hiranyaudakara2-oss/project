import { ShieldAlert, Wrench } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useIsDesktopDevice } from '../lib/device';
import { BRAND_LOGO_URL } from '../lib/progression';

interface MaintenanceScreenProps {
  onOpenAdmin: () => void;
}

export function MaintenanceScreen({ onOpenAdmin }: MaintenanceScreenProps) {
  const { appSettings, isAdmin, logout } = useAuth();
  const isDesktop = useIsDesktopDevice();

  return (
    <div className="min-h-screen arena-backdrop text-slate-100 flex items-center justify-center p-6">
      <div className="w-full max-w-lg glass-panel-accent rounded-3xl p-8 text-center space-y-6">
        <div className="mx-auto w-20 h-20 rounded-2xl overflow-hidden border border-cyan-400/35 bg-[#0B1221] shadow-[0_0_24px_rgba(6,182,212,0.22)]">
          <img
            src={BRAND_LOGO_URL}
            alt="TECH QUIZ ARENA Logo"
            referrerPolicy="no-referrer"
            className="w-full h-full object-cover"
          />
        </div>

        <div className="inline-flex items-center gap-2 text-amber-400 text-xs font-semibold tracking-wider uppercase">
          <Wrench className="w-4 h-4" />
          <span>Scheduled Maintenance</span>
        </div>

        <div className="space-y-2">
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-white">
            TECH QUIZ <span className="text-cyan-400">ARENA</span>
          </h1>
          <p className="text-sm text-slate-300 leading-relaxed">
            {appSettings.maintenanceMessage ||
              'The Arena is temporarily offline for upgrades. Please check back shortly.'}
          </p>
        </div>

        <div className="pt-2 flex flex-wrap items-center justify-center gap-3">
          {isAdmin && isDesktop && (
            <button
              type="button"
              onClick={onOpenAdmin}
              className="hidden lg:inline-flex items-center gap-2 rounded-xl btn-arena-primary px-5 py-2.5 text-sm font-semibold text-white min-h-[44px] cursor-pointer active:scale-[0.96] transition-transform"
            >
              <ShieldAlert className="w-4 h-4" />
              Open Admin Console
            </button>
          )}
          <button
            type="button"
            onClick={() => void logout()}
            className="rounded-xl glass-panel hover:border-white/20 px-5 py-2.5 text-sm font-medium text-slate-300 hover:text-white transition-colors min-h-[44px] cursor-pointer"
          >
            Sign Out
          </button>
        </div>
      </div>
    </div>
  );
}
