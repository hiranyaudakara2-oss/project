import { useCallback, useEffect, useRef, useState } from 'react';
import { AnimatePresence, MotionConfig, motion } from 'motion/react';
import { CheckCircle2, Monitor } from 'lucide-react';
import { AuthProvider, useAuth } from './context/AuthContext';
import { useAnnouncements } from './hooks/useAnnouncements';
import { useIsDesktopDevice } from './lib/device';
import { ErrorBoundary } from './components/ErrorBoundary';
import { LoadingExperience } from './components/LoadingExperience';
import { LoginScreen } from './components/LoginScreen';
import { ProfileSetupScreen } from './components/ProfileSetupScreen';
import { MaintenanceScreen } from './components/MaintenanceScreen';
import { SuspendedScreen } from './components/SuspendedScreen';
import { AppShell } from './components/AppShell';
import { HomeDashboard } from './components/HomeDashboard';
import { GameModesHub } from './components/GameModesHub';
import { LeaderboardView } from './components/LeaderboardView';
import { SettingsView } from './components/SettingsView';
import { AdminDashboard } from './components/AdminDashboard';
import { OfflineIndicator } from './components/PWAInstallButton';
import { LevelUpOverlay, type LevelUpEvent } from './components/LevelUpOverlay';
import { AnnouncementBanner } from './components/AnnouncementBanner';
import type { NavTab } from './types/arena';

function readRoomCodeFromUrl(): string {
  if (typeof window === 'undefined') return '';
  const params = new URLSearchParams(window.location.search);
  const raw = params.get('room') || '';
  return raw.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);
}

function isAdminPath(): boolean {
  if (typeof window === 'undefined') return false;
  return window.location.pathname.toLowerCase().startsWith('/admin');
}

function ArenaRouter() {
  const {
    firebaseUser,
    authReady,
    profileLoading,
    profile,
    isAdmin,
    appSettings,
  } = useAuth();
  const isDesktop = useIsDesktopDevice();
  const [bootFinished, setBootFinished] = useState(false);
  const [initialRoomCode, setInitialRoomCode] = useState<string>(() => readRoomCodeFromUrl());
  const [autoLaunchDaily, setAutoLaunchDaily] = useState(false);
  const [activeTab, setActiveTab] = useState<NavTab>(() =>
    readRoomCodeFromUrl() ? 'modes' : 'home'
  );
  const [adminOpen, setAdminOpen] = useState<boolean>(() => isAdminPath());
  const [leaderboardRefreshKey, setLeaderboardRefreshKey] = useState(0);
  const [globalToast, setGlobalToast] = useState<string | null>(null);
  const [levelUpEvent, setLevelUpEvent] = useState<LevelUpEvent | null>(null);
  const [focusAlertsToken, setFocusAlertsToken] = useState(0);

  const prevLevelRef = useRef<{ uid: string; level: number } | null>(null);

  const {
    notifications,
    readIds,
    unreadCount,
    banner,
    markRead,
    dismissBanner,
  } = useAnnouncements({
    uid: profile?.uid,
    notificationsEnabled: profile?.notificationsEnabled ?? true,
  });

  // Trigger celebratory Level-Up overlay whenever the active player levels up
  useEffect(() => {
    if (!profile) {
      prevLevelRef.current = null;
      return;
    }

    const prev = prevLevelRef.current;
    if (!prev || prev.uid !== profile.uid) {
      prevLevelRef.current = { uid: profile.uid, level: profile.level };
      return;
    }

    if (profile.level > prev.level) {
      setLevelUpEvent({
        fromLevel: prev.level,
        toLevel: profile.level,
        id: Date.now(),
      });
    }
    prevLevelRef.current = { uid: profile.uid, level: profile.level };
  }, [profile]);

  useEffect(() => {
    const onPopState = () => {
      setAdminOpen(isAdminPath());
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  useEffect(() => {
    if (!globalToast) return;
    const timer = window.setTimeout(() => setGlobalToast(null), 4200);
    return () => window.clearTimeout(timer);
  }, [globalToast]);

  const openAdmin = useCallback(() => {
    if (!isDesktop) return;
    setAdminOpen(true);
    if (typeof window !== 'undefined' && !isAdminPath()) {
      window.history.pushState(null, '', '/admin');
    }
  }, [isDesktop]);

  const handleRanksReset = useCallback((summary: string) => {
    setLeaderboardRefreshKey((prev) => prev + 1);
    setGlobalToast(summary);
  }, []);

  const handleOpenNotifications = useCallback(() => {
    setActiveTab('home');
    setFocusAlertsToken((t) => t + 1);
  }, []);

  const closeAdmin = useCallback(() => {
    setAdminOpen(false);
    if (typeof window !== 'undefined' && isAdminPath()) {
      window.history.pushState(null, '', '/');
    }
  }, []);

  const consumeInitialRoomCode = useCallback(() => {
    setInitialRoomCode('');
    if (typeof window !== 'undefined') {
      const url = new URL(window.location.href);
      if (url.searchParams.has('room')) {
        url.searchParams.delete('room');
        window.history.replaceState(null, '', url.pathname + url.search);
      }
    }
  }, []);

  // Strictly block mobile & tablet viewports (< 1024px) from accessing /admin
  if ((adminOpen || isAdminPath()) && !isDesktop) {
    return (
      <div className="h-[100dvh] overflow-hidden arena-backdrop text-slate-100 flex items-center justify-center p-5 pt-safe pb-safe">
        <motion.div
          initial={{ opacity: 0, scale: 0.94, y: 12 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
          className="w-full max-w-md glass-panel-accent rounded-3xl p-7 text-center space-y-4"
        >
          <div className="mx-auto w-12 h-12 rounded-2xl bg-amber-500/15 border border-amber-400/35 flex items-center justify-center text-amber-400">
            <Monitor className="w-6 h-6" />
          </div>
          <h1 className="font-display text-lg font-bold text-white tracking-wide">
            Admin Panel is only accessible on a desktop/laptop screen.
          </h1>
          <p className="text-xs text-slate-400 leading-relaxed">
            Please switch to a desktop or laptop viewport (1024px or wider) to manage Arena settings, ranks, and announcements.
          </p>
          <button
            type="button"
            onClick={closeAdmin}
            className="w-full min-h-[46px] rounded-xl btn-arena-primary text-sm font-semibold text-white cursor-pointer active:scale-[0.97] transition-transform"
          >
            Return to Game Home
          </button>
        </motion.div>
      </div>
    );
  }

  if (!bootFinished && !(adminOpen || isAdminPath())) {
    return <LoadingExperience onComplete={() => setBootFinished(true)} />;
  }

  if (!authReady || profileLoading) {
    return (
      <div className="h-[100dvh] arena-backdrop flex items-center justify-center">
        <div className="w-8 h-8 rounded-full border-2 border-cyan-400 border-t-transparent animate-spin" />
      </div>
    );
  }

  // Dedicated Mobile-Friendly Cloud Admin Console (supports direct /admin route)
  if (adminOpen || isAdminPath()) {
    return (
      <AdminDashboard
        onExit={closeAdmin}
        onRanksReset={handleRanksReset}
        onViewLeaderboard={() => {
          setActiveTab('leaderboard');
          closeAdmin();
        }}
      />
    );
  }

  // Unauthenticated visitor -> Login / Guest entry
  if (!firebaseUser && !profile) {
    return <LoginScreen />;
  }

  // Authenticated Google/Email player without profile yet -> First-time setup
  if (firebaseUser && !firebaseUser.isAnonymous && !profile) {
    return <ProfileSetupScreen />;
  }

  if (!profile) {
    return <LoginScreen />;
  }

  if (profile.isSuspended) {
    return <SuspendedScreen />;
  }

  // Global Maintenance Mode enforcement
  if (appSettings.maintenanceMode && !isAdmin) {
    return <MaintenanceScreen onOpenAdmin={openAdmin} />;
  }

  return (
    <AppShell
      activeTab={activeTab}
      onChangeTab={(t) => setActiveTab(t)}
      onOpenAdmin={openAdmin}
      unreadCount={unreadCount}
      onOpenNotifications={handleOpenNotifications}
    >
      <AnimatePresence mode="wait" initial={false}>
        <motion.div
          key={activeTab}
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -8 }}
          transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
          className="h-full md:h-auto min-h-0"
        >
          {activeTab === 'home' && (
            <HomeDashboard
              onNavigateModes={() => setActiveTab('modes')}
              onLaunchDailyChallenge={() => {
                setAutoLaunchDaily(true);
                setActiveTab('modes');
              }}
              notifications={notifications}
              readIds={readIds}
              unreadCount={unreadCount}
              onMarkRead={markRead}
              focusAlertsToken={focusAlertsToken}
            />
          )}
          {activeTab === 'modes' && (
            <GameModesHub
              autoLaunchDaily={autoLaunchDaily}
              onClearAutoLaunch={() => setAutoLaunchDaily(false)}
              initialRoomCode={initialRoomCode}
              onConsumeInitialRoomCode={consumeInitialRoomCode}
            />
          )}
          {activeTab === 'leaderboard' && <LeaderboardView key={leaderboardRefreshKey} />}
          {activeTab === 'settings' && (
            <SettingsView onOpenAdmin={openAdmin} />
          )}
        </motion.div>
      </AnimatePresence>

      <AnnouncementBanner
        notification={banner}
        onDismiss={dismissBanner}
        onOpen={(notif) => {
          void markRead(notif.id);
          dismissBanner();
          handleOpenNotifications();
        }}
      />

      <LevelUpOverlay
        event={levelUpEvent}
        onDismiss={() => setLevelUpEvent(null)}
      />

      <AnimatePresence>
        {globalToast && (
          <motion.div
            initial={{ opacity: 0, y: -16, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -12, scale: 0.96 }}
            role="status"
            aria-live="polite"
            className="fixed top-16 md:top-20 left-1/2 -translate-x-1/2 z-50 w-[calc(100%-24px)] max-w-md rounded-2xl bg-[#0B1221]/95 backdrop-blur-2xl border border-emerald-400/45 shadow-[0_12px_36px_rgba(2,6,23,0.75)] px-4 py-3 flex items-center gap-2.5 text-xs font-medium text-emerald-200"
          >
            <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
            <span className="flex-1">{globalToast}</span>
          </motion.div>
        )}
      </AnimatePresence>
    </AppShell>
  );
}

export default function App() {
  return (
    <MotionConfig reducedMotion="user">
      <ErrorBoundary>
        <AuthProvider>
          <ArenaRouter />
          <OfflineIndicator />
        </AuthProvider>
      </ErrorBoundary>
    </MotionConfig>
  );
}
