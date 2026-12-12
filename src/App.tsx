import { useState } from 'react';
import { AuthProvider, useAuth } from './context/AuthContext';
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

function ArenaRouter() {
  const {
    firebaseUser,
    authReady,
    profileLoading,
    profile,
    isAdmin,
    appSettings,
  } = useAuth();

  const [bootFinished, setBootFinished] = useState(false);
  const [activeTab, setActiveTab] = useState<NavTab>('home');
  const [adminOpen, setAdminOpen] = useState(false);
  const [autoLaunchDaily, setAutoLaunchDaily] = useState(false);

  if (!bootFinished) {
    return <LoadingExperience onComplete={() => setBootFinished(true)} />;
  }

  if (!authReady || profileLoading) {
    return (
      <div className="min-h-screen bg-[#070B14] flex items-center justify-center">
        <div className="w-8 h-8 rounded-full border-2 border-blue-500 border-t-transparent animate-spin" />
      </div>
    );
  }

  if (!firebaseUser) {
    return <LoginScreen />;
  }

  // Dedicated Desktop Admin Console
  if (adminOpen && isAdmin) {
    return <AdminDashboard onExit={() => setAdminOpen(false)} />;
  }

  // Global Maintenance Mode enforcement across all browsers/devices
  if (appSettings.maintenanceMode) {
    return <MaintenanceScreen onOpenAdmin={() => setAdminOpen(true)} />;
  }

  if (!profile) {
    return <ProfileSetupScreen />;
  }

  if (profile.isSuspended) {
    return <SuspendedScreen />;
  }

  return (
    <AppShell
      activeTab={activeTab}
      onChangeTab={(t) => setActiveTab(t)}
      onOpenAdmin={() => setAdminOpen(true)}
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
        />
      )}
      {activeTab === 'leaderboard' && <LeaderboardView />}
      {activeTab === 'settings' && (
        <SettingsView onOpenAdmin={() => setAdminOpen(true)} />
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
