import { useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  Bell,
  Check,
  Info,
  LogOut,
  Music,
  Save,
  Shield,
  Upload,
  Volume2,
} from 'lucide-react';
import { doc, serverTimestamp, writeBatch } from 'firebase/firestore';
import { useAuth } from '../context/AuthContext';
import { auth, db, handleFirestoreError, OperationType } from '../lib/firebase';
import { arenaAudio } from '../lib/audio';
import { useIsDesktopDevice } from '../lib/device';
import { uploadImageToImgBB } from '../lib/imgbb';
import { GAMING_AVATARS } from '../lib/progression';
import { FIELD_LIMITS } from '../types/arena';

type InfoDocKey = 'about' | 'team' | 'terms' | 'privacy';

export function SettingsView({
  onOpenAdmin,
}: {
  onOpenAdmin: () => void;
}) {
  const {
    firebaseUser,
    profile,
    privateProfile,
    appSettings,
    isGuestSession,
    authError,
    loginWithGoogle,
    updateLocalProfile,
    logout,
    refreshProfile,
  } = useAuth();

  const isDesktop = useIsDesktopDevice();
  const [displayName, setDisplayName] = useState(profile?.displayName || '');
  const [schoolName, setSchoolName] = useState(privateProfile?.schoolName || '');
  const [birthday, setBirthday] = useState(privateProfile?.birthday || '');
  const [avatarUrl, setAvatarUrl] = useState(profile?.avatarUrl || '');
  const [uploadingAvatar, setUploadingAvatar] = useState(false);
  const [soundOn, setSoundOn] = useState(profile?.soundEnabled ?? true);
  const [musicOn, setMusicOn] = useState(profile?.musicEnabled ?? true);
  const [notifOn, setNotifOn] = useState(profile?.notificationsEnabled ?? true);
  const [saving, setSaving] = useState(false);
  const [savedNotice, setSavedNotice] = useState<string | null>(null);
  const [errorNotice, setErrorNotice] = useState<string | null>(null);
  const [activeInfoDoc, setActiveInfoDoc] = useState<InfoDocKey | null>(null);
  const [settingsTab, setSettingsTab] = useState<'profile' | 'audio' | 'account'>('profile');

  if (!profile) return null;

  const effectiveMusicOn = profile.musicEnabled ?? musicOn;

  const avatarChoices = [
    ...(firebaseUser?.photoURL
      ? [{ id: 'google', label: 'Google Photo', url: firebaseUser.photoURL }]
      : []),
    ...(avatarUrl &&
    avatarUrl !== firebaseUser?.photoURL &&
    !GAMING_AVATARS.some((g) => g.url === avatarUrl)
      ? [{ id: 'custom-uploaded', label: 'Custom', url: avatarUrl }]
      : []),
    ...GAMING_AVATARS,
  ];

  const handleAvatarUpload = async (file: File) => {
    setErrorNotice(null);
    setSavedNotice(null);
    setUploadingAvatar(true);
    try {
      const displayUrl = await uploadImageToImgBB(file, { maxDimension: 512, quality: 0.85 });
      setAvatarUrl(displayUrl);
      setSavedNotice('Avatar uploaded via ImgBB. Click Save Profile Changes to apply.');
    } catch (err) {
      setErrorNotice(err instanceof Error ? err.message : 'Failed to upload avatar.');
    } finally {
      setUploadingAvatar(false);
    }
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorNotice(null);
    setSavedNotice(null);
    const cleanName = displayName.trim();
    const cleanSchool = schoolName.trim();
    if (
      cleanName.length < FIELD_LIMITS.DISPLAY_NAME_MIN ||
      cleanName.length > FIELD_LIMITS.DISPLAY_NAME_MAX
    ) {
      setErrorNotice('Player name must be 2–40 characters.');
      return;
    }

    setSaving(true);
    arenaAudio.playClick();

    try {
      if (!auth.currentUser) {
        updateLocalProfile({
          ...profile,
          displayName: cleanName,
          avatarUrl,
          soundEnabled: soundOn,
          musicEnabled: musicOn,
          notificationsEnabled: notifOn,
        });
        arenaAudio.setPreferences(soundOn, musicOn);
        setSavedNotice('Guest settings updated.');
        return;
      }

      const batch = writeBatch(db);
      batch.update(doc(db, 'users', profile.uid), {
        displayName: cleanName,
        avatarUrl,
        soundEnabled: soundOn,
        musicEnabled: musicOn,
        notificationsEnabled: notifOn,
        updatedAt: serverTimestamp(),
      });

      if (privateProfile && cleanSchool.length >= 2 && /^\d{4}-\d{2}-\d{2}$/.test(birthday)) {
        batch.update(doc(db, 'users', profile.uid, 'private', 'info'), {
          fullName: cleanName,
          schoolName: cleanSchool,
          birthday,
          updatedAt: serverTimestamp(),
        });
      }

      batch.set(
        doc(db, 'leaderboard', profile.uid),
        {
          uid: profile.uid,
          playerId: profile.playerId,
          displayName: cleanName,
          avatarUrl,
          level: profile.level,
          xp: profile.xp,
          rankPoints: profile.rankPoints,
          weeklyRankPoints: profile.weeklyRankPoints,
          monthlyRankPoints: profile.monthlyRankPoints,
          accuracy: profile.accuracy,
          customWins: profile.customWins,
          eventWins: profile.eventWins,
          gamesPlayed: profile.gamesPlayed,
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      );

      await batch.commit();
      arenaAudio.setPreferences(soundOn, musicOn);
      await refreshProfile();
      setSavedNotice('Settings synced to cloud.');
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `users/${profile.uid}`);
    } finally {
      setSaving(false);
    }
  };

  const togglePreference = async (
    key: 'soundEnabled' | 'musicEnabled' | 'notificationsEnabled',
    nextVal: boolean
  ) => {
    if (key === 'soundEnabled') setSoundOn(nextVal);
    if (key === 'musicEnabled') setMusicOn(nextVal);
    if (key === 'notificationsEnabled') setNotifOn(nextVal);

    arenaAudio.setPreferences(
      key === 'soundEnabled' ? nextVal : soundOn,
      key === 'musicEnabled' ? nextVal : musicOn
    );

    if (!auth.currentUser) {
      updateLocalProfile({ ...profile, [key]: nextVal });
      return;
    }

    try {
      const batch = writeBatch(db);
      batch.update(doc(db, 'users', profile.uid), {
        [key]: nextVal,
        updatedAt: serverTimestamp(),
      });
      await batch.commit();
    } catch {
      // ignore quick toggle failure
    }
  };

  return (
    <div className="h-full flex flex-col min-h-0 gap-2.5 max-w-4xl mx-auto md:h-auto md:block md:space-y-5">
      <div className="shrink-0 flex flex-wrap items-center justify-between gap-2.5">
        <div className="min-w-0">
          <h1 className="font-display text-xl sm:text-2xl font-bold text-white">Settings</h1>
          <p className="text-xs sm:text-sm text-slate-400 hidden sm:block">
            Customize your profile, ImgBB avatar, audio preferences, and app installation.
          </p>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          {isDesktop && (
            <button
              type="button"
              onClick={() => {
                arenaAudio.playClick();
                onOpenAdmin();
              }}
              className="hidden lg:inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-blue-600 to-cyan-500 hover:from-blue-500 hover:to-cyan-400 px-4 py-2 text-xs font-semibold text-white min-h-[44px] cursor-pointer shadow-lg shadow-cyan-500/20 transition-all active:scale-[0.96]"
            >
              <Shield className="w-4 h-4" />
              <span>Admin Panel</span>
            </button>
          )}
        </div>
      </div>

      {/* Mobile Segmented Control */}
      <div
        role="tablist"
        aria-label="Settings sections"
        className="md:hidden shrink-0 grid grid-cols-3 gap-1 p-1 rounded-2xl glass-panel"
      >
        {(
          [
            { id: 'profile', label: 'Profile' },
            { id: 'audio', label: 'Audio' },
            { id: 'account', label: 'Account' },
          ] as const
        ).map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            aria-selected={settingsTab === t.id}
            onClick={() => {
              arenaAudio.playClick();
              setSettingsTab(t.id);
            }}
            className={`min-h-[40px] rounded-xl text-xs font-semibold transition-all cursor-pointer ${
              settingsTab === t.id ? 'btn-arena-primary text-white' : 'text-slate-400'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      <div className="flex-1 min-h-0 scroll-inner md:overflow-visible grid grid-cols-1 lg:grid-cols-12 gap-4 md:gap-5">
        {/* Profile Edit Form */}
        <form
          onSubmit={handleSaveProfile}
          className={`lg:col-span-7 glass-panel-accent rounded-2xl md:rounded-3xl p-4 sm:p-6 space-y-3.5 md:space-y-4 h-fit ${
            settingsTab === 'profile' ? 'block' : 'hidden md:block'
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-display text-lg font-bold text-white">Player Profile</h2>
            <label className="inline-flex items-center gap-1.5 rounded-xl bg-cyan-500/12 hover:bg-cyan-500/22 border border-cyan-400/30 px-3.5 py-2 text-xs font-semibold text-cyan-300 cursor-pointer min-h-[40px] transition-colors">
              <Upload className="w-3.5 h-3.5" />
              <span>{uploadingAvatar ? 'Uploading...' : 'Upload Avatar'}</span>
              <input
                type="file"
                accept="image/png,image/jpeg,image/webp,image/gif"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) void handleAvatarUpload(f);
                }}
              />
            </label>
          </div>

          <div>
            <label className="block text-xs text-slate-400 mb-2">Avatar</label>
            <div className="grid grid-cols-5 gap-2.5">
              {avatarChoices.map((av) => (
                <button
                  key={av.id}
                  type="button"
                  onClick={() => setAvatarUrl(av.url)}
                  className={`rounded-xl p-1.5 border transition-all cursor-pointer ${
                    avatarUrl === av.url
                      ? 'border-cyan-400 bg-cyan-500/15 shadow-[0_0_18px_rgba(6,182,212,0.22)]'
                      : 'glass-inset hover:border-white/20'
                  }`}
                >
                  <img
                    src={av.url}
                    alt={av.label}
                    referrerPolicy="no-referrer"
                    className="w-12 h-12 mx-auto rounded-lg object-cover"
                  />
                </button>
              ))}
            </div>
          </div>

          <div>
            <label className="block text-xs text-slate-400 mb-1.5">Player Name</label>
            <input
              type="text"
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              maxLength={FIELD_LIMITS.DISPLAY_NAME_MAX}
              className="w-full rounded-xl glass-inset focus:border-cyan-400/60 focus:outline-none px-4 py-2.5 text-sm text-white min-h-[46px]"
            />
          </div>

          {!isGuestSession && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs text-slate-400 mb-1.5">School Name</label>
                <input
                  type="text"
                  value={schoolName}
                  onChange={(e) => setSchoolName(e.target.value)}
                  maxLength={FIELD_LIMITS.SCHOOL_NAME_MAX}
                  className="w-full rounded-xl glass-inset focus:border-cyan-400/60 focus:outline-none px-4 py-2.5 text-sm text-white min-h-[46px]"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-400 mb-1.5">Birthday</label>
                <input
                  type="date"
                  value={birthday}
                  onChange={(e) => setBirthday(e.target.value)}
                  className="w-full rounded-xl glass-inset focus:border-cyan-400/60 focus:outline-none px-4 py-2.5 text-sm text-white min-h-[46px]"
                />
              </div>
            </div>
          )}

          {savedNotice && (
            <div className="rounded-xl bg-emerald-500/10 border border-emerald-500/30 px-3.5 py-2.5 text-xs text-emerald-300 flex items-center gap-2">
              <Check className="w-4 h-4 shrink-0" />
              {savedNotice}
            </div>
          )}

          {errorNotice && (
            <div className="rounded-xl bg-rose-500/10 border border-rose-500/30 px-3.5 py-2.5 text-xs text-rose-300">
              {errorNotice}
            </div>
          )}

          <button
            type="submit"
            disabled={saving || uploadingAvatar}
            className="w-full min-h-[48px] flex items-center justify-center gap-2 rounded-xl btn-arena-primary text-sm font-semibold text-white cursor-pointer disabled:opacity-60"
          >
            <Save className="w-4 h-4" />
            {saving ? 'Saving Changes...' : 'Save Profile Changes'}
          </button>
        </form>

        {/* Preferences & Account Info */}
        <div
          className={`lg:col-span-5 space-y-4 md:space-y-5 ${
            settingsTab === 'audio' || settingsTab === 'account' ? 'block' : 'hidden md:block'
          }`}
        >
          <div
            className={`glass-panel rounded-2xl md:rounded-3xl p-4 sm:p-6 space-y-2 ${
              settingsTab === 'audio' ? 'block' : 'hidden md:block'
            }`}
          >
            <h2 className="font-display text-lg font-bold text-white mb-2">Audio &amp; Alerts</h2>

            <div className="divide-y divide-white/[0.06]">
              <label className="flex items-center justify-between py-3 cursor-pointer">
                <span className="flex items-center gap-2.5 text-sm text-slate-200">
                  <Volume2 className="w-4 h-4 text-cyan-400" />
                  Sound Effects
                </span>
                <input
                  type="checkbox"
                  checked={soundOn}
                  onChange={(e) => void togglePreference('soundEnabled', e.target.checked)}
                  className="w-5 h-5 accent-cyan-400"
                />
              </label>

              <label className="flex items-center justify-between py-3 cursor-pointer">
                <span className="flex items-center gap-2.5 text-sm text-slate-200">
                  <Music className="w-4 h-4 text-blue-400" />
                  Background Music
                </span>
                <input
                  type="checkbox"
                  checked={effectiveMusicOn}
                  onChange={(e) => void togglePreference('musicEnabled', e.target.checked)}
                  className="w-5 h-5 accent-cyan-400"
                />
              </label>

              <label className="flex items-center justify-between py-3 cursor-pointer">
                <span className="flex items-center gap-2.5 text-sm text-slate-200">
                  <Bell className="w-4 h-4 text-amber-400" />
                  Event Notifications
                </span>
                <input
                  type="checkbox"
                  checked={notifOn}
                  onChange={(e) =>
                    void togglePreference('notificationsEnabled', e.target.checked)
                  }
                  className="w-5 h-5 accent-cyan-400"
                />
              </label>
            </div>
          </div>

          <div
            className={`glass-panel rounded-2xl md:rounded-3xl p-4 sm:p-6 space-y-4 ${
              settingsTab === 'account' ? 'block' : 'hidden md:block'
            }`}
          >
            <h2 className="font-display text-lg font-bold text-white">Account &amp; Version</h2>
            <div className="space-y-2 text-xs text-slate-400">
              <div className="flex justify-between gap-2">
                <span>Account Type</span>
                <span className="text-slate-200 truncate max-w-[200px]">
                  {firebaseUser?.email || 'Guest Visitor'}
                </span>
              </div>
              <div className="flex justify-between gap-2">
                <span>Player ID</span>
                <span className="font-mono-num text-cyan-300 font-bold">
                  {profile.playerId}
                </span>
              </div>
              <div className="flex justify-between gap-2">
                <span>App Version</span>
                <span className="font-mono-num text-emerald-300">
                  v{appSettings.currentVersion} (Latest v{appSettings.latestVersion})
                </span>
              </div>
            </div>

            {isGuestSession && (
              <button
                type="button"
                onClick={() => void loginWithGoogle()}
                className="w-full min-h-[46px] flex items-center justify-center gap-2 rounded-xl bg-white hover:bg-slate-100 active:scale-[0.985] text-xs font-semibold text-slate-900 cursor-pointer transition-all"
              >
                Link Google Account to Save Permanently
              </button>
            )}

            {authError && (
              <div className="rounded-xl bg-rose-500/10 border border-rose-500/30 px-3.5 py-2.5 text-xs text-rose-300">
                {authError}
              </div>
            )}

            {appSettings.releaseNotes && (
              <div className="glass-inset rounded-xl p-3 text-xs text-slate-400">
                {appSettings.releaseNotes}
              </div>
            )}

            <button
              type="button"
              onClick={() => void logout()}
              className="w-full min-h-[46px] flex items-center justify-center gap-2 rounded-xl bg-rose-500/12 hover:bg-rose-500/22 border border-rose-500/30 text-sm font-semibold text-rose-300 cursor-pointer transition-colors"
            >
              <LogOut className="w-4 h-4" />
              Log Out
            </button>
          </div>
        </div>

        {/* Info Pages Footer Links (inside Account tab on mobile, footer strip on desktop) */}
        <div
          className={`lg:col-span-12 glass-panel rounded-2xl p-3.5 sm:p-4 flex flex-wrap items-center justify-between gap-2.5 ${
            settingsTab === 'account' ? 'flex' : 'hidden md:flex'
          }`}
        >
          <div className="flex items-center gap-2 text-xs text-slate-400">
            <Info className="w-4 h-4 text-cyan-400" />
            <span>Platform Information</span>
          </div>
          <div className="flex flex-wrap gap-2">
            {(
              [
                ['about', 'About Us'],
                ['team', 'Our Team'],
                ['terms', 'Terms & Conditions'],
                ['privacy', 'Privacy Policy'],
              ] as Array<[InfoDocKey, string]>
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setActiveInfoDoc(key)}
                className="rounded-xl glass-inset hover:border-white/20 px-3 py-2 text-xs font-medium text-slate-300 hover:text-white min-h-[40px] cursor-pointer transition-colors"
              >
                {label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Mobile slide-up bottom sheet / desktop centered dialog */}
      <AnimatePresence>
        {activeInfoDoc && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={() => setActiveInfoDoc(null)}
            className="fixed inset-0 z-50 flex items-end md:items-center justify-center bg-black/75 backdrop-blur-md md:p-4"
          >
            <motion.div
              initial={{ y: '100%' }}
              animate={{ y: 0 }}
              exit={{ y: '100%' }}
              transition={{ type: 'spring', stiffness: 360, damping: 34 }}
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-lg max-h-[82dvh] md:max-h-[90dvh] flex flex-col glass-panel-accent rounded-t-3xl md:rounded-3xl p-5 pb-safe md:p-6 space-y-4"
            >
              <div
                aria-hidden="true"
                className="md:hidden mx-auto w-10 h-1 rounded-full bg-white/20 shrink-0 -mt-1"
              />
              <h3 className="font-display text-lg sm:text-xl font-bold text-white shrink-0">
                {activeInfoDoc === 'about'
                  ? 'About TECH QUIZ ARENA'
                  : activeInfoDoc === 'team'
                    ? 'Our Team — TEAM HIRUSA'
                    : activeInfoDoc === 'terms'
                      ? 'Terms & Conditions'
                      : 'Privacy Policy'}
              </h3>
              <div className="flex-1 min-h-0 scroll-inner text-sm text-slate-300 leading-relaxed space-y-2 md:max-h-64">
                {activeInfoDoc === 'about' && (
                  <p>
                    TECH QUIZ ARENA is a competitive multiplayer quiz gaming platform built to test engineering, AI, and cybersecurity mastery across solo, weekly ranked, real-time multiplayer, and tournament modes.
                  </p>
                )}
                {activeInfoDoc === 'team' && (
                  <p>
                    Engineered by TEAM HIRUSA with a focus on real-time fairness, mobile-first PWA ergonomics, and competitive esports presentation.
                  </p>
                )}
                {activeInfoDoc === 'terms' && (
                  <p>
                    Players must compete fairly. Automated scripts, score tampering, or disruptive behavior in custom rooms may result in account suspension.
                  </p>
                )}
                {activeInfoDoc === 'privacy' && (
                  <p>
                    Your email, school name, and birthday are stored in an isolated private Firestore record accessible only to you and verified administrators. Public leaderboards display only your Player ID, avatar, name, and game statistics.
                  </p>
                )}
              </div>
              <button
                type="button"
                onClick={() => setActiveInfoDoc(null)}
                className="shrink-0 w-full min-h-[46px] rounded-xl btn-arena-primary text-sm font-semibold text-white cursor-pointer"
              >
                Close
              </button>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
