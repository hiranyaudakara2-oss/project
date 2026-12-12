import { Gamepad2, Home, Settings, Shield, Trophy } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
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
  const { isAdmin } = useAuth();

  return (
    <div className="min-h-screen bg-[#070B14] text-slate-100 flex flex-col">
      {/* Desktop & Mobile Top Navigation Header (3-Zone Contract) */}
      <header className="sticky top-0 z-30 bg-[#070B14]/90 backdrop-blur-md border-b border-slate-800/80 pt-safe">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-14 sm:h-16 flex items-center justify-between gap-8">
          {/* Zone 1: Brand Wordmark */}
          <button
            type="button"
            onClick={() => onChangeTab('home')}
            className="flex items-center gap-2.5 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <img
              src={BRAND_LOGO_URL}
              alt="TECH QUIZ ARENA"
              referrerPolicy="no-referrer"
              className="w-8 h-8 rounded-lg object-cover border border-blue-500/40"
            />
            <span className="font-display text-base sm:text-lg font-extrabold tracking-tight text-white">
              TECH QUIZ ARENA
            </span>
          </button>

          {/* Zone 2: Desktop 4 Primary Nav Links */}
          <nav className="hidden md:flex items-center gap-6">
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
                  className={`whitespace-nowrap shrink-0 text-xs font-semibold tracking-wider py-1.5 border-b-2 transition-colors cursor-pointer ${
                    active
                      ? 'text-blue-400 border-blue-500'
                      : 'text-slate-400 border-transparent hover:text-white'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </nav>

          {/* Zone 3: Primary Action (PWA Install or Admin Console) */}
          <div className="flex items-center gap-2.5 shrink-0">
            <PWAInstallButton compact />
            {isAdmin && (
              <button
                type="button"
                onClick={onOpenAdmin}
                className="hidden lg:inline-flex items-center gap-1.5 rounded-xl bg-violet-600/20 hover:bg-violet-600/30 border border-violet-500/40 px-3.5 py-2 text-xs font-semibold text-violet-200 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Shield className="w-3.5 h-3.5" />
                <span>Admin</span>
              </button>
            )}
          </div>
        </div>
      </header>

      {/* Main Content Container */}
      <main className="flex-1 w-full max-w-7xl mx-auto px-4 sm:px-6 pt-5 pb-24 md:pb-10">
        {children}
      </main>

      {/* Mobile Fixed Bottom Navigation Bar (4 items, compact 64px height + safe area) */}
      <nav
        aria-label="Primary mobile navigation"
        className="md:hidden fixed bottom-0 left-0 right-0 z-40 bg-[#0B1020]/95 backdrop-blur-lg border-t border-slate-800/90 pb-safe"
      >
        <div className="grid grid-cols-4 h-16 items-center">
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
                className={`flex flex-col items-center justify-center min-h-[48px] transition-colors cursor-pointer ${
                  active ? 'text-blue-400' : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                <Icon className={`w-5 h-5 ${active ? 'scale-110' : ''} transition-transform`} />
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
