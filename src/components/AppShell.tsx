import { Gamepad2, Home, Settings, Shield, Trophy } from 'lucide-react';
import { useIsDesktopDevice } from '../lib/device';
import { arenaAudio } from '../lib/audio';
import { BRAND_LOGO_URL } from '../lib/progression';
import type { NavTab } from '../types/arena';
import { PWAInstallButton } from './PWAInstallButton';

interface AppShellProps {
  activeTab: NavTab;
  onChangeTab: (tab: NavTab) => void;
  onOpenAdmin: () => void;
  children: React.ReactNode;
}

const NAV_ITEMS: Array<{ id: NavTab; label: string; icon: typeof Home }> = [
  { id: 'home', label: 'HOME', icon: Home },
  { id: 'modes', label: 'GAME MODE', icon: Gamepad2 },
  { id: 'leaderboard', label: 'LEADERBOARD', icon: Trophy },
  { id: 'settings', label: 'SETTINGS', icon: Settings },
];

export function AppShell({
  activeTab,
  onChangeTab,
  onOpenAdmin,
  children,
}: AppShellProps) {
  const isDesktop = useIsDesktopDevice();

  return (
    <div className="min-h-screen arena-backdrop text-slate-100 flex flex-col overflow-x-clip">
      {/* Desktop & Mobile Top Navigation Header */}
      <header className="sticky top-0 z-30 bg-[#070B14]/78 backdrop-blur-2xl border-b border-white/[0.08] shadow-[inset_0_-1px_0_0_rgba(34,211,238,0.08)] pt-safe">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-14 sm:h-16 flex items-center justify-between gap-4 sm:gap-8">
          {/* Zone 1: Brand Wordmark */}
          <button
            type="button"
            onClick={() => onChangeTab('home')}
            className="flex items-center gap-2.5 whitespace-nowrap shrink-0 cursor-pointer group"
          >
            <div className="w-8 h-8 rounded-xl overflow-hidden border border-cyan-400/40 bg-[#0B1221] shadow-[0_0_16px_rgba(6,182,212,0.22)] shrink-0">
              <img
                src={BRAND_LOGO_URL}
                alt="TECH QUIZ ARENA"
                referrerPolicy="no-referrer"
                className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-200"
              />
            </div>
            <span className="font-display text-base sm:text-lg font-extrabold tracking-tight text-white">
              TECH QUIZ <span className="text-cyan-400">ARENA</span>
            </span>
          </button>

          {/* Zone 2: Desktop 4 Primary Nav Links */}
          <nav className="hidden md:flex items-center gap-1.5 bg-white/[0.03] border border-white/[0.06] rounded-xl p-1">
            {NAV_ITEMS.map((item) => {
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    arenaAudio.playClick();
                    onChangeTab(item.id);
                  }}
                  className={`whitespace-nowrap shrink-0 text-xs font-semibold tracking-wider px-3.5 py-2 rounded-lg transition-all cursor-pointer ${
                    active
                      ? 'bg-gradient-to-r from-blue-600/90 to-cyan-500/90 text-white shadow-[0_4px_16px_-4px_rgba(6,182,212,0.5)]'
                      : 'text-slate-400 hover:text-white hover:bg-white/[0.04]'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </nav>

          {/* Zone 3: Primary Action (PWA Install & Strictly Desktop-Only Admin Button) */}
          <div className="flex items-center gap-2.5 shrink-0">
            <PWAInstallButton compact />
            {isDesktop && (
              <button
                type="button"
                onClick={onOpenAdmin}
                className="inline-flex items-center gap-1.5 rounded-xl bg-cyan-500/12 hover:bg-cyan-500/22 border border-cyan-400/30 px-3.5 py-2 min-h-[38px] text-xs font-semibold text-cyan-200 whitespace-nowrap shrink-0 transition-colors cursor-pointer"
                title="Admin Panel"
              >
                <Shield className="w-3.5 h-3.5 text-cyan-400" />
                <span>Admin</span>
              </button>
            )}
          </div>
        </div>
      </header>

      {/* Main Content Container */}
      <main className="flex-1 w-full max-w-7xl mx-auto px-4 sm:px-6 pt-6 pb-24 md:pb-12">
        {children}
      </main>

      {/* Mobile Fixed Bottom Navigation Bar */}
      <nav
        aria-label="Primary mobile navigation"
        className="md:hidden fixed bottom-0 left-0 right-0 z-40 bg-[#070B14]/88 backdrop-blur-2xl border-t border-white/[0.08] shadow-[0_-10px_30px_rgba(2,6,23,0.75)] pb-safe"
      >
        <div className="grid grid-cols-4 h-16 items-stretch">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  arenaAudio.playClick();
                  onChangeTab(item.id);
                }}
                className={`relative flex flex-col items-center justify-center min-h-[48px] transition-colors cursor-pointer ${
                  active ? 'text-cyan-400' : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {active && (
                  <span
                    aria-hidden="true"
                    className="absolute top-0 left-1/2 -translate-x-1/2 w-8 h-0.5 rounded-b-full bg-gradient-to-r from-blue-400 to-cyan-400 shadow-[0_0_10px_rgba(34,211,238,0.8)]"
                  />
                )}
                <Icon
                  className={`w-5 h-5 transition-transform duration-150 ${
                    active ? 'scale-110' : ''
                  }`}
                />
                <span className="text-[10px] font-semibold tracking-tight mt-1 whitespace-nowrap">
                  {item.label}
                </span>
              </button>
            );
          })}
        </div>
      </nav>
    </div>
  );
}
