import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import {
  onAuthStateChanged,
  signInWithPopup,
  signOut,
  type User,
} from 'firebase/auth';
import {
  doc,
  getDoc,
  onSnapshot,
  serverTimestamp,
  setDoc,
} from 'firebase/firestore';
import {
  auth,
  db,
  getAuthHeaders,
  googleProvider,
  handleFirestoreError,
  OperationType,
} from '../lib/firebase';
import { arenaAudio } from '../lib/audio';
import type { AppSettings, UserPrivate, UserPublic } from '../types/arena';

const DEFAULT_APP_SETTINGS: AppSettings = {
  maintenanceMode: false,
  maintenanceMessage: 'TECH QUIZ ARENA is undergoing scheduled maintenance. Please check back shortly.',
  currentVersion: '1.0.0',
  latestVersion: '1.0.0',
  releaseNotes: 'Initial Arena release.',
  updateAnnouncement: '',
  dailyChallengeTitle: 'Daily Tech Sprint',
  dailyChallengeSubjectId: '',
  updatedBy: '',
};

interface AuthContextValue {
  firebaseUser: User | null;
  authReady: boolean;
  profileLoading: boolean;
  profile: UserPublic | null;
  privateProfile: UserPrivate | null;
  isAdmin: boolean;
  appSettings: AppSettings;
  authError: string | null;
  loginWithGoogle: () => Promise<void>;
  logout: () => Promise<void>;
  refreshProfile: () => Promise<void>;
  syncLeaderboardSnapshot: (nextProfile: UserPublic) => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [profileLoading, setProfileLoading] = useState(false);
  const [profile, setProfile] = useState<UserPublic | null>(null);
  const [privateProfile, setPrivateProfile] = useState<UserPrivate | null>(null);
  const [isAdmin, setIsAdmin] = useState(false);
  const [appSettings, setAppSettings] = useState<AppSettings>(DEFAULT_APP_SETTINGS);
  const [authError, setAuthError] = useState<string | null>(null);

  // Listen to global app settings in real time (Maintenance mode, Version, Daily Challenge)
  useEffect(() => {
    const settingsRef = doc(db, 'appSettings', 'global');
    const unsub = onSnapshot(
      settingsRef,
      (snap) => {
        if (snap.exists()) {
          setAppSettings({
            ...DEFAULT_APP_SETTINGS,
            ...(snap.data() as Partial<AppSettings>),
          });
        }
      },
      () => {
        // Ignore if uninitialized before first admin seed
      }
    );
    return unsub;
  }, []);

  const loadPrivateAndAdmin = useCallback(async (user: User) => {
    try {
      const privSnap = await getDoc(doc(db, 'users', user.uid, 'private', 'info'));
      if (privSnap.exists()) {
        setPrivateProfile(privSnap.data() as UserPrivate);
      } else {
        setPrivateProfile(null);
      }
    } catch {
      setPrivateProfile(null);
    }

    try {
      const headers = await getAuthHeaders();
      const res = await fetch('/api/auth/admin-status', { headers });
      if (res.ok) {
        const data = (await res.json()) as { isAdmin?: boolean };
        setIsAdmin(Boolean(data.isAdmin));
      } else {
        setIsAdmin(false);
      }
    } catch {
      setIsAdmin(false);
    }
  }, []);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (user) => {
      setFirebaseUser(user);
      setAuthError(null);
      if (!user) {
        setProfile(null);
        setPrivateProfile(null);
        setIsAdmin(false);
        setProfileLoading(false);
        setAuthReady(true);
        return;
      }

      setProfileLoading(true);
      await loadPrivateAndAdmin(user);
      setAuthReady(true);
    });
    return unsub;
  }, [loadPrivateAndAdmin]);

  // Live listener on current user's public profile when signed in
  useEffect(() => {
    if (!authReady || !firebaseUser) return;
    const uid = firebaseUser.uid;
    const userRef = doc(db, 'users', uid);

    const unsub = onSnapshot(
      userRef,
      (snap) => {
        if (snap.exists()) {
          const data = snap.data() as UserPublic;
          setProfile(data);
          arenaAudio.setPreferences(data.soundEnabled, data.musicEnabled);
        } else {
          setProfile(null);
        }
        setProfileLoading(false);
      },
      (err) => {
        setProfileLoading(false);
        handleFirestoreError(err, OperationType.GET, `users/${uid}`);
      }
    );

    return unsub;
  }, [authReady, firebaseUser]);

  const refreshProfile = useCallback(async () => {
    if (!firebaseUser) return;
    await loadPrivateAndAdmin(firebaseUser);
    const snap = await getDoc(doc(db, 'users', firebaseUser.uid));
    if (snap.exists()) {
      setProfile(snap.data() as UserPublic);
    }
  }, [firebaseUser, loadPrivateAndAdmin]);

  const syncLeaderboardSnapshot = useCallback(async (nextProfile: UserPublic) => {
    try {
      await setDoc(doc(db, 'leaderboard', nextProfile.uid), {
        uid: nextProfile.uid,
        playerId: nextProfile.playerId,
        displayName: nextProfile.displayName,
        avatarUrl: nextProfile.avatarUrl,
        level: nextProfile.level,
        xp: nextProfile.xp,
        rankPoints: nextProfile.rankPoints,
        weeklyRankPoints: nextProfile.weeklyRankPoints,
        monthlyRankPoints: nextProfile.monthlyRankPoints,
        accuracy: nextProfile.accuracy,
        customWins: nextProfile.customWins,
        eventWins: nextProfile.eventWins,
        gamesPlayed: nextProfile.gamesPlayed,
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `leaderboard/${nextProfile.uid}`);
    }
  }, []);

  const loginWithGoogle = useCallback(async () => {
    setAuthError(null);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Google Sign-In failed.';
      setAuthError(msg);
    }
  }, []);

  const logout = useCallback(async () => {
    arenaAudio.stopAmbientMusic();
    await signOut(auth);
  }, []);

  return (
    <AuthContext.Provider
      value={{
        firebaseUser,
        authReady,
        profileLoading,
        profile,
        privateProfile,
        isAdmin,
        appSettings,
        authError,
        loginWithGoogle,
        logout,
        refreshProfile,
        syncLeaderboardSnapshot,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
