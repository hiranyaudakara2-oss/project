import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { Bell, Gamepad2, Home, Music, Settings, Shield, Trophy, VolumeX } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useIsDesktopDevice } from '../lib/device';
import { arenaAudio } from '../lib/audio';
import { BRAND_LOGO_URL, computeLevelState } from '../lib/progression';
import type { NavTab } from '../types/arena';
import { PWAInstallButton } from './PWAInstallButton';

interface AppShellProps {
  activeTab: NavTab;
  onChangeTab: (tab: NavTab) => void;
  onOpenAdmin: () => void;
  unreadCount?: number;
  onOpenNotifications?: () => void;
  children: React.ReactNode;
}

const NAV_ITEMS: Array<{ id: NavTab; label: string; title: string; icon: typeof Home }> = [
  { id: 'home', label: 'HOME', title: 'Arena', icon: Home },
  { id: 'modes', label: 'MODES', title: 'Game Modes', icon: Gamepad2 },
  { id: 'leaderboard', label: 'RANKS', title: 'Leaderboard', icon: Trophy },
  { id: 'settings', label: 'SETTINGS', title: 'Settings', icon: Settings },
];

const ARENA_EASE: [number, number, number, number] = [0.22, 1, 0.36, 1];

export function AppShell({
  activeTab,
  onChangeTab,
  onOpenAdmin,
  unreadCount = 0,
  onOpenNotifications,
  children,
}: AppShellProps) {
  const { profile, toggleMusic } = useAuth();
  const isDesktop = useIsDesktopDevice();
  const prefersReducedMotion = useReducedMotion();
  const musicEnabled = profile?.musicEnabled ?? true;
  const level = profile ? computeLevelState(profile.xp).level : 1;

  const mainRef = useRef<HTMLElement | null>(null);
  const [innerScrolled, setInnerScrolled] = useState(false);

  // Subtle top bar elevation when scrolling inside any inner scroll container
  useEffect(() => {
    const mainEl = mainRef.current;
    if (!mainEl) return;

    const handleScroll = (e: Event) => {
      const target = e.target as HTMLElement | null;
      if (!target || typeof target.scrollTop !== 'number') return;
      setInnerScrolled(target.scrollTop > 8);
    };

    mainEl.addEventListener('scroll', handleScroll, { capture: true, passive: true });
    return () => {
      mainEl.removeEventListener('scroll', handleScroll, { capture: true });
    };
  }, []);

  useEffect(() => {
    setInnerScrolled(false);
  }, [activeTab]);

  const currentTitle = NAV_ITEMS.find((item) => item.id === activeTab)?.title ?? 'Arena';

  return (
    <div
      id="app-shell"
      className="h-[100dvh] overflow-hidden flex flex-col md:h-auto md:min-h-screen md:overflow-visible arena-backdrop text-slate-100"
    >
      {/* Premium Sticky Top App Bar (56px mobile / 64px desktop) */}
      <header
        className={`shrink-0 md:sticky md:top-0 z-30 pt-safe border-b transition-colors duration-200 ${
          innerScrolled
            ? 'bg-[#070B14]/90 backdrop-blur-xl border-cyan-400/20 shadow-[0_8px_28px_-12px_rgba(2,6,23,0.92)]'
            : 'bg-[#070B14]/72 backdrop-blur-xl border-white/[0.08] shadow-[inset_0_-1px_0_0_rgba(34,211,238,0.06)]'
        }`}
      >
        <div className="max-w-7xl mx-auto px-3 sm:px-6 h-14 md:h-16 flex items-center justify-between gap-2 sm:gap-6">
          {/* Zone 1: Mobile Compact Avatar/Level Pill + Dynamic View Title | Desktop Brand Wordmark */}
          <div className="flex items-center gap-2.5 min-w-0">
            {/* Mobile Avatar + Lv Pill (falls back to brand logo if no profile) */}
            <button
              type="button"
              onClick={() => {
                arenaAudio.playClick();
                onChangeTab('home');
              }}
              aria-label="Go to Arena Home"
              className="md:hidden relative flex items-center shrink-0 cursor-pointer active:scale-[0.95] transition-transform"
            >
              <div className="w-9 h-9 rounded-full overflow-hidden border border-cyan-400/45 bg-[#0B1221] shadow-[0_0_14px_rgba(6,182,212,0.22)]">
                <img
                  src={profile?.avatarUrl || BRAND_LOGO_URL}
                  alt={profile?.displayName || 'TECH QUIZ ARENA'}
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover"
                />
              </div>
              {profile && (
                <span className="absolute -bottom-1 -right-1 rounded-full bg-gradient-to-r from-blue-600 to-cyan-500 border border-[#070B14] px-1.5 py-[1px] font-mono-num text-[9px] font-extrabold text-white leading-none shadow-sm">
                  {level}
                </span>
              )}
            </button>

            {/* Mobile Dynamic View Title with Cross-Fade + Vertical Slide */}
            <div className="md:hidden relative h-6 flex items-center min-w-0 overflow-hidden">
              <AnimatePresence mode="wait" initial={false}>
                <motion.span
                  key={activeTab}
                  initial={
                    prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: 10 }
                  }
                  animate={{ opacity: 1, y: 0 }}
                  exit={
                    prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: -10 }
                  }
                  transition={{ duration: 0.2, ease: ARENA_EASE }}
                  className="font-display text-[17px] font-extrabold tracking-tight text-white truncate"
                >
                  {currentTitle}
                </motion.span>
              </AnimatePresence>
            </div>

            {/* Desktop Brand Wordmark */}
            <button
              type="button"
              onClick={() => {
                arenaAudio.playClick();
                onChangeTab('home');
              }}
              className="hidden md:flex items-center gap-2.5 whitespace-nowrap shrink-0 cursor-pointer group active:scale-[0.97] transition-transform"
            >
              <div className="w-8 h-8 rounded-xl overflow-hidden border border-cyan-400/40 bg-[#0B1221] shadow-[0_0_16px_rgba(6,182,212,0.22)] shrink-0">
                <img
                  src={BRAND_LOGO_URL}
                  alt="TECH QUIZ ARENA"
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-200"
                />
              </div>
              <span className="font-display text-lg font-extrabold tracking-tight text-white">
                TECH QUIZ <span className="text-cyan-400">ARENA</span>
              </span>
            </button>
          </div>

          {/* Zone 2: Desktop 4 Primary Nav Links with Shared Active Pill */}
          <nav className="hidden md:flex items-center gap-1 bg-white/[0.03] border border-white/[0.06] rounded-xl p-1">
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
                  className={`relative whitespace-nowrap shrink-0 text-xs font-semibold tracking-wider px-3.5 py-2 rounded-lg transition-colors cursor-pointer active:scale-[0.96] ${
                    active ? 'text-white' : 'text-slate-400 hover:text-white'
                  }`}
                >
                  {active && (
                    <motion.span
                      layoutId="desktop-nav-pill"
                      transition={{ type: 'spring', stiffness: 420, damping: 32 }}
                      className="absolute inset-0 rounded-lg bg-gradient-to-r from-blue-600/90 to-cyan-500/90 shadow-[0_4px_16px_-4px_rgba(6,182,212,0.5)]"
                    />
                  )}
                  <span className="relative z-10">{item.title.toUpperCase()}</span>
                </button>
              );
            })}
          </nav>

          {/* Zone 3: Minimal Circular Icon Buttons (Notifications, Music, PWA) + Strictly Desktop-Only Admin Button */}
          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            {onOpenNotifications && (
              <button
                type="button"
                onClick={() => {
                  arenaAudio.playClick();
                  onOpenNotifications();
                }}
                aria-label={
                  unreadCount > 0
                    ? `Open announcements (${unreadCount} unread)`
                    : 'Open announcements'
                }
                title={unreadCount > 0 ? `${unreadCount} unread announcements` : 'Announcements'}
                className="relative inline-flex items-center justify-center rounded-full border w-9 h-9 md:w-[38px] md:h-[38px] bg-white/[0.04] border-white/[0.09] text-slate-200 hover:text-white hover:border-cyan-400/40 transition-all active:scale-[0.94] cursor-pointer"
              >
                <Bell className="w-4 h-4" />
                {unreadCount > 0 && (
                  <span
                    aria-hidden="true"
                    className="absolute top-1.5 right-1.5 flex h-2 w-2"
                  >
                    <span className="arena-dot-ping absolute inline-flex h-full w-full rounded-full bg-cyan-400 opacity-85" />
                    <span className="relative inline-flex rounded-full h-2 w-2 bg-cyan-400 border border-[#070B14]" />
                  </span>
                )}
              </button>
            )}

            <button
              type="button"
              onClick={() => {
                arenaAudio.playClick();
                void toggleMusic();
              }}
              aria-label={musicEnabled ? 'Mute background music' : 'Play background music'}
              title={musicEnabled ? 'Background Music: On' : 'Background Music: Off'}
              className={`inline-flex items-center justify-center rounded-full border w-9 h-9 md:w-[38px] md:h-[38px] transition-all active:scale-[0.94] cursor-pointer ${
                musicEnabled
                  ? 'bg-cyan-500/14 border-cyan-400/35 text-cyan-300 hover:bg-cyan-500/22'
                  : 'bg-white/[0.04] border-white/[0.09] text-slate-400 hover:text-white hover:border-white/20'
              }`}
            >
              {musicEnabled ? <Music className="w-4 h-4" /> : <VolumeX className="w-4 h-4" />}
            </button>

            <PWAInstallButton compact />

            {/* Strictly Desktop/Laptop Only (>= 1024px) */}
            {isDesktop && (
              <button
                type="button"
                onClick={() => {
                  arenaAudio.playClick();
                  onOpenAdmin();
                }}
                aria-label="Open Admin Panel"
                className="hidden lg:inline-flex items-center justify-center gap-1.5 rounded-xl bg-cyan-500/12 hover:bg-cyan-500/22 border border-cyan-400/30 min-h-[38px] px-3.5 text-xs font-semibold text-cyan-200 whitespace-nowrap shrink-0 transition-all active:scale-[0.96] cursor-pointer"
                title="Admin Panel"
              >
                <Shield className="w-3.5 h-3.5 text-cyan-400" />
                <span>Admin</span>
              </button>
            )}
          </div>
        </div>
      </header>

      {/* Main Content Stage (Locked viewport on mobile; normal document flow on desktop) */}
      <main
        ref={mainRef}
        className="flex-1 min-h-0 overflow-hidden w-full max-w-7xl mx-auto px-3 sm:px-6 pt-2.5 pb-2 md:overflow-visible md:pt-6 md:pb-12"
      >
        {children}
      </main>

      {/* Mobile Fixed-Zone Bottom Navigation Bar (64px + safe-area-inset-bottom) with Animated Active Indicator Pill */}
      <nav
        aria-label="Primary mobile navigation"
        className="md:hidden shrink-0 z-40 bg-[#070B14]/92 backdrop-blur-2xl border-t border-white/[0.08] shadow-[0_-10px_30px_rgba(2,6,23,0.75)] pb-safe select-none"
      >
        <div className="grid grid-cols-4 h-16 items-stretch px-1">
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
                className={`relative flex flex-col items-center justify-center min-h-[44px] active:scale-[0.94] transition-colors cursor-pointer ${
                  active ? 'text-cyan-300' : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {active && (
                  <>
                    <motion.span
                      layoutId="mobile-nav-bar"
                      aria-hidden="true"
                      transition={{ type: 'spring', stiffness: 460, damping: 34 }}
                      className="absolute top-0 left-1/2 -translate-x-1/2 w-8 h-0.5 rounded-b-full bg-gradient-to-r from-blue-400 to-cyan-400 shadow-[0_0_12px_rgba(34,211,238,0.85)]"
                    />
                    <motion.span
                      layoutId="mobile-nav-pill"
                      aria-hidden="true"
                      transition={{ type: 'spring', stiffness: 420, damping: 32 }}
                      className="absolute inset-x-2 inset-y-1.5 rounded-2xl bg-cyan-500/12 border border-cyan-400/20"
                    />
                  </>
                )}
                <span className="relative z-10">
                  <Icon
                    className={`w-5 h-5 transition-transform duration-200 ${
                      active ? 'scale-105' : ''
                    }`}
                  />
                  {item.id === 'home' && unreadCount > 0 && (
                    <span
                      aria-hidden="true"
                      className="absolute -top-0.5 -right-1 flex h-2 w-2"
                    >
                      <span className="arena-dot-ping absolute inline-flex h-full w-full rounded-full bg-cyan-400 opacity-80" />
                      <span className="relative inline-flex rounded-full h-2 w-2 bg-cyan-400" />
                    </span>
                  )}
                </span>
                <span className="relative z-10 text-[10px] font-semibold tracking-tight mt-0.5 whitespace-nowrap">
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
