import { useCallback, useEffect, useState } from 'react';
import { Monitor } from 'lucide-react';
import { AuthProvider, useAuth } from './context/AuthContext';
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

  useEffect(() => {
    const onPopState = () => {
      setAdminOpen(isAdminPath());
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const openAdmin = useCallback(() => {
    if (!isDesktop) return;
    setAdminOpen(true);
    if (typeof window !== 'undefined' && !isAdminPath()) {
      window.history.pushState(null, '', '/admin');
    }
  }, [isDesktop]);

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

  // Immediate mobile/tablet block if navigating directly to /admin
  if ((adminOpen || isAdminPath()) && !isDesktop) {
    return (
      <div className="min-h-screen bg-[#070B14] text-slate-100 flex items-center justify-center p-6">
        <div className="w-full max-w-md rounded-2xl bg-[#0B1221]/90 backdrop-blur-xl border border-cyan-500/30 p-7 text-center space-y-4 shadow-2xl">
          <div className="mx-auto w-12 h-12 rounded-xl bg-amber-500/15 border border-amber-500/30 flex items-center justify-center text-amber-400">
            <Monitor className="w-6 h-6" />
          </div>
          <h1 className="font-display text-lg font-bold text-white tracking-wide">
            Admin Panel is only accessible from a Laptop or Desktop computer
          </h1>
          <p className="text-xs text-slate-400 leading-relaxed">
            Please switch to a desktop or laptop screen (1024px+ with pointer input) to manage TECH QUIZ ARENA.
          </p>
          <button
            type="button"
            onClick={closeAdmin}
            className="w-full min-h-[44px] rounded-xl bg-gradient-to-r from-blue-600 to-cyan-500 hover:from-blue-500 hover:to-cyan-400 text-sm font-semibold text-white cursor-pointer"
          >
            Return to Game Home
          </button>
        </div>
      </div>
    );
  }

  if (!bootFinished && !(adminOpen || isAdminPath())) {
    return <LoadingExperience onComplete={() => setBootFinished(true)} />;
  }

  if (!authReady || profileLoading) {
    return (
      <div className="min-h-screen bg-[#070B14] flex items-center justify-center">
        <div className="w-8 h-8 rounded-full border-2 border-cyan-400 border-t-transparent animate-spin" />
      </div>
    );
  }

  // Dedicated Desktop Cloud Admin Console (supports direct /admin Email/Password & Google login)
  if (adminOpen || isAdminPath()) {
    return <AdminDashboard onExit={closeAdmin} />;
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
    >
      {activeTab === 'home' && (
        <HomeDashboard
          onNavigateModes={() => setActiveTab('modes')}
          onLaunchDailyChallenge={() => {
            setAutoLaunchDaily(true);
            setActiveTab('modes');
          }}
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
      {activeTab === 'leaderboard' && <LeaderboardView />}
      {activeTab === 'settings' && (
        <SettingsView onOpenAdmin={openAdmin} />
      )}
    </AppShell>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <AuthProvider>
        <ArenaRouter />
        <OfflineIndicator />
      </AuthProvider>
    </ErrorBoundary>
  );
}
