import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { FirebaseError } from 'firebase/app';
import {
  onAuthStateChanged,
  signInAnonymously,
  signInWithEmailAndPassword,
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
  updateDoc,
} from 'firebase/firestore';
import {
  auth,
  db,
  googleProvider,
  handleFirestoreError,
  OperationType,
} from '../lib/firebase';
import { arenaAudio } from '../lib/audio';
import { GAMING_AVATARS, getMonthlyResetKey, getWeeklyResetKey } from '../lib/progression';
import type { AppSettings, UserPrivate, UserPublic } from '../types/arena';

const OWNER_ADMIN_EMAIL = 'hiranyaudakara2@gmail.com';

const DEFAULT_APP_SETTINGS: AppSettings = {
  maintenanceMode: false,
  maintenanceMessage:
    'TECH QUIZ ARENA is undergoing scheduled maintenance. Please check back shortly.',
  currentVersion: '1.1.0',
  latestVersion: '1.1.0',
  releaseNotes: 'Real-time Firestore Multiplayer, Cloud Admin Auth, and PWA Native Shell.',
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
  isGuestSession: boolean;
  appSettings: AppSettings;
  authError: string | null;
  loginWithGoogle: () => Promise<void>;
  loginWithEmail: (email: string, password: string) => Promise<void>;
  enterAsGuest: (nickname: string) => Promise<void>;
  updateLocalProfile: (nextProfile: UserPublic) => void;
  logout: () => Promise<void>;
  refreshProfile: () => Promise<void>;
  syncLeaderboardSnapshot: (nextProfile: UserPublic) => Promise<void>;
  toggleMusic: () => Promise<void>;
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
  const [guestMode, setGuestMode] = useState(false);
  const googleSignInInFlightRef = useRef(false);

  // Real-time listener for global app settings (Maintenance mode, Version, Daily Challenge)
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
        // Fallback to defaults if uninitialized before first admin seed
      }
    );
    return unsub;
  }, []);

  const verifyAdminInCloud = useCallback(async (user: User): Promise<boolean> => {
    try {
      const adminDocRef = doc(db, 'admins', user.uid);
      const adminSnap = await getDoc(adminDocRef);
      if (adminSnap.exists() && adminSnap.data()?.role === 'admin') {
        setIsAdmin(true);
        return true;
      }

      const email = (user.email || '').toLowerCase().trim();
      if (user.emailVerified === true && email === OWNER_ADMIN_EMAIL) {
        setIsAdmin(true);
        // Auto-register verified owner in cloud `admins` collection
        await setDoc(
          adminDocRef,
          {
            uid: user.uid,
            email,
            displayName: user.displayName || 'Arena Owner',
            role: 'admin',
            createdAt: serverTimestamp(),
          },
          { merge: true }
        ).catch(() => {});
        return true;
      }

      setIsAdmin(false);
      return false;
    } catch {
      const email = (user.email || '').toLowerCase().trim();
      const fallbackOwner = user.emailVerified === true && email === OWNER_ADMIN_EMAIL;
      setIsAdmin(fallbackOwner);
      return fallbackOwner;
    }
  }, []);

  const loadPrivateAndAdmin = useCallback(
    async (user: User) => {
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

      await verifyAdminInCloud(user);
    },
    [verifyAdminInCloud]
  );

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (user) => {
      if (guestMode && !user) return;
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

      // If anonymous auth restored on reload, keep guest mode flag synced
      if (user.isAnonymous) {
        setGuestMode(true);
      } else {
        setGuestMode(false);
      }

      setProfileLoading(true);
      await loadPrivateAndAdmin(user);
      setAuthReady(true);
    });
    return unsub;
  }, [guestMode, loadPrivateAndAdmin]);

  // Real-time listener on current user's public profile when signed in with persistent account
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
        } else if (!firebaseUser.isAnonymous) {
          setProfile(null);
        }
        setProfileLoading(false);
      },
      (err) => {
        setProfileLoading(false);
        if (!firebaseUser.isAnonymous) {
          handleFirestoreError(err, OperationType.GET, `users/${uid}`);
        }
      }
    );

    return unsub;
  }, [authReady, firebaseUser]);

  const refreshProfile = useCallback(async () => {
    if (!firebaseUser || firebaseUser.isAnonymous) return;
    await loadPrivateAndAdmin(firebaseUser);
    const snap = await getDoc(doc(db, 'users', firebaseUser.uid));
    if (snap.exists()) {
      setProfile(snap.data() as UserPublic);
    }
  }, [firebaseUser, loadPrivateAndAdmin]);

  const syncLeaderboardSnapshot = useCallback(async (nextProfile: UserPublic) => {
    if (!auth.currentUser) return;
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

  const formatAuthErrorMessage = (err: unknown): string => {
    if (err instanceof FirebaseError || (typeof err === 'object' && err !== null && 'code' in err)) {
      const code = String((err as { code?: unknown }).code || '');
      switch (code) {
        case 'auth/popup-closed-by-user':
        case 'auth/cancelled-popup-request':
          return 'Google sign-in popup was closed before completing. Click Continue with Google to try again, or play as a Guest.';
        case 'auth/popup-blocked':
          return 'Your browser blocked the sign-in popup. Allow popups for this site and try again.';
        case 'auth/unauthorized-domain':
          return 'This domain is not authorized for Google Sign-In in Firebase Authentication.';
        case 'auth/network-request-failed':
          return 'Network error during authentication. Check your connection and try again.';
        case 'auth/invalid-credential':
        case 'auth/wrong-password':
        case 'auth/user-not-found':
          return 'Invalid email or password.';
        case 'auth/too-many-requests':
          return 'Too many sign-in attempts. Please wait a moment and try again.';
        default:
          break;
      }
    }
    return err instanceof Error ? err.message : 'Authentication failed.';
  };

  const loginWithGoogle = useCallback(async () => {
    if (googleSignInInFlightRef.current) return;
    googleSignInInFlightRef.current = true;
    setAuthError(null);
    try {
      await signInWithPopup(auth, googleProvider);
      setGuestMode(false);
    } catch (err) {
      setAuthError(formatAuthErrorMessage(err));
    } finally {
      googleSignInInFlightRef.current = false;
    }
  }, []);

  const loginWithEmail = useCallback(async (email: string, password: string) => {
    setAuthError(null);
    try {
      const cred = await signInWithEmailAndPassword(auth, email.trim(), password);
      setGuestMode(false);
      await verifyAdminInCloud(cred.user);
    } catch (err) {
      const msg = formatAuthErrorMessage(err);
      setAuthError(msg);
      throw new Error(msg);
    }
  }, [verifyAdminInCloud]);

  const enterAsGuest = useCallback(async (nickname: string) => {
    setAuthError(null);
    setGuestMode(true);
    const cleanName = nickname.trim().slice(0, 30) || 'CyberVisitor';
    const guestPlayerId = `G${Math.random().toString(36).toUpperCase().replace(/[^A-Z0-9]/g, 'X').slice(0, 4).padEnd(4, '7')}`;
    const randomAvatar = GAMING_AVATARS[Math.floor(Math.random() * GAMING_AVATARS.length)].url;

    let activeUid = `guest_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    try {
      const anonCred = await signInAnonymously(auth);
      activeUid = anonCred.user.uid;
    } catch {
      // Anonymous auth might be disabled in Firebase Console; still allow full guest play
    }

    const guestProfile: UserPublic = {
      uid: activeUid,
      playerId: guestPlayerId,
      displayName: cleanName,
      avatarUrl: randomAvatar,
      xp: 0,
      level: 1,
      rankPoints: 0,
      weeklyRankPoints: 0,
      monthlyRankPoints: 0,
      weeklyMatchesPlayed: 0,
      weeklyResetKey: getWeeklyResetKey(),
      monthlyResetKey: getMonthlyResetKey(),
      gamesPlayed: 0,
      gamesWon: 0,
      correctAnswers: 0,
      totalQuestionsAnswered: 0,
      accuracy: 0,
      customWins: 0,
      eventWins: 0,
      dailyStreak: 0,
      lastDailyChallengeDate: '',
      soundEnabled: true,
      musicEnabled: true,
      notificationsEnabled: true,
      isSuspended: false,
    };

    if (auth.currentUser) {
      try {
        await setDoc(doc(db, 'users', activeUid), {
          ...guestProfile,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        await setDoc(doc(db, 'leaderboard', activeUid), {
          uid: activeUid,
          playerId: guestPlayerId,
          displayName: cleanName,
          avatarUrl: randomAvatar,
          level: 1,
          xp: 0,
          rankPoints: 0,
          weeklyRankPoints: 0,
          monthlyRankPoints: 0,
          accuracy: 0,
          customWins: 0,
          eventWins: 0,
          gamesPlayed: 0,
          updatedAt: serverTimestamp(),
        });
      } catch {
        // Fallback to in-memory guest profile if Firestore guest creation is blocked
      }
    }

    setProfile(guestProfile);
    arenaAudio.setPreferences(guestProfile.soundEnabled, guestProfile.musicEnabled);
    setAuthReady(true);
    setProfileLoading(false);
  }, []);

  const updateLocalProfile = useCallback((nextProfile: UserPublic) => {
    setProfile(nextProfile);
  }, []);

  const toggleMusic = useCallback(async () => {
    if (!profile) return;
    const nextMusic = !profile.musicEnabled;
    arenaAudio.setPreferences(profile.soundEnabled, nextMusic);
    setProfile({ ...profile, musicEnabled: nextMusic });

    if (!auth.currentUser) return;
    try {
      await updateDoc(doc(db, 'users', profile.uid), {
        musicEnabled: nextMusic,
        updatedAt: serverTimestamp(),
      });
    } catch {
      // Non-critical toggle sync; local audio preference already applied
    }
  }, [profile]);

  const logout = useCallback(async () => {
    arenaAudio.stopAmbientMusic();
    setGuestMode(false);
    setProfile(null);
    setPrivateProfile(null);
    setIsAdmin(false);
    await signOut(auth).catch(() => {});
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
        isGuestSession: guestMode || Boolean(firebaseUser?.isAnonymous),
        appSettings,
        authError,
        loginWithGoogle,
        loginWithEmail,
        enterAsGuest,
        updateLocalProfile,
        logout,
        refreshProfile,
        syncLeaderboardSnapshot,
        toggleMusic,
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
