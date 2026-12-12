import { useState } from 'react';
import {
  Bell,
  Check,
  Info,
  LogOut,
  Music,
  Save,
  Shield,
  Volume2,
} from 'lucide-react';
import { doc, serverTimestamp, writeBatch } from 'firebase/firestore';
import { useAuth } from '../context/AuthContext';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import { arenaAudio } from '../lib/audio';
import { GAMING_AVATARS } from '../lib/progression';
import { FIELD_LIMITS } from '../types/arena';
import { PWAInstallButton } from './PWAInstallButton';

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
    isAdmin,
    logout,
    refreshProfile,
  } = useAuth();

  const [displayName, setDisplayName] = useState(profile?.displayName || '');
  const [schoolName, setSchoolName] = useState(privateProfile?.schoolName || '');
  const [birthday, setBirthday] = useState(privateProfile?.birthday || '');
  const [avatarUrl, setAvatarUrl] = useState(profile?.avatarUrl || '');
  const [soundOn, setSoundOn] = useState(profile?.soundEnabled ?? true);
  const [musicOn, setMusicOn] = useState(profile?.musicEnabled ?? false);
  const [notifOn, setNotifOn] = useState(profile?.notificationsEnabled ?? true);
  const [saving, setSaving] = useState(false);
  const [savedNotice, setSavedNotice] = useState<string | null>(null);
  const [activeInfoDoc, setActiveInfoDoc] = useState<InfoDocKey | null>(null);

  if (!profile || !firebaseUser) return null;

  const avatarChoices = [
    ...(firebaseUser.photoURL
      ? [{ id: 'google', label: 'Google Photo', url: firebaseUser.photoURL }]
      : []),
    ...GAMING_AVATARS,
  ];

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = displayName.trim();
    const cleanSchool = schoolName.trim();
    if (
      cleanName.length < FIELD_LIMITS.DISPLAY_NAME_MIN ||
      cleanName.length > FIELD_LIMITS.DISPLAY_NAME_MAX
    ) {
      setSavedNotice('Player name must be 2–40 characters.');
      return;
    }

    setSaving(true);
    setSavedNotice(null);
    arenaAudio.playClick();

    try {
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

      batch.update(doc(db, 'leaderboard', profile.uid), {
        displayName: cleanName,
        avatarUrl,
        updatedAt: serverTimestamp(),
      });

      await batch.commit();
      arenaAudio.setPreferences(soundOn, musicOn);
      await refreshProfile();
      setSavedNotice('Settings saved.');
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
    <div className="space-y-5 max-w-4xl mx-auto">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold text-white">Settings</h1>
          <p className="text-sm text-slate-400">
            Customize your profile, audio preferences, and app installation.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <PWAInstallButton />
          {isAdmin && (
            <button
              type="button"
              onClick={onOpenAdmin}
              className="inline-flex items-center gap-2 rounded-xl bg-violet-600 hover:bg-violet-500 px-4 py-2.5 text-xs font-semibold text-white min-h-[44px] cursor-pointer"
            >
              <Shield className="w-4 h-4" />
              Admin Panel
            </button>
          )}
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Profile Edit Form */}
        <form
          onSubmit={handleSaveProfile}
          className="lg:col-span-7 rounded-2xl bg-[#0D1323] border border-slate-800 p-5 sm:p-6 space-y-4"
        >
          <h2 className="font-display text-lg font-bold text-white">Player Profile</h2>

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
                      ? 'border-blue-500 bg-blue-500/15'
                      : 'border-slate-800 bg-[#090E1B]'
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
            <label className="block text-xs text-slate-400 mb-1">Player Name</label>
            <input
              type="text"
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              maxLength={FIELD_LIMITS.DISPLAY_NAME_MAX}
              className="w-full rounded-xl bg-[#090E1B] border border-slate-800 px-4 py-2.5 text-sm text-white min-h-[44px]"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs text-slate-400 mb-1">School Name</label>
              <input
                type="text"
                value={schoolName}
                onChange={(e) => setSchoolName(e.target.value)}
                maxLength={FIELD_LIMITS.SCHOOL_NAME_MAX}
                className="w-full rounded-xl bg-[#090E1B] border border-slate-800 px-4 py-2.5 text-sm text-white min-h-[44px]"
              />
            </div>
            <div>
              <label className="block text-xs text-slate-400 mb-1">Birthday</label>
              <input
                type="date"
                value={birthday}
                onChange={(e) => setBirthday(e.target.value)}
                className="w-full rounded-xl bg-[#090E1B] border border-slate-800 px-4 py-2.5 text-sm text-white min-h-[44px]"
              />
            </div>
          </div>

          {savedNotice && (
            <div className="rounded-xl bg-emerald-500/10 border border-emerald-500/30 px-3.5 py-2.5 text-xs text-emerald-300 flex items-center gap-2">
              <Check className="w-4 h-4" />
              {savedNotice}
            </div>
          )}

          <button
            type="submit"
            disabled={saving}
            className="w-full min-h-[46px] flex items-center justify-center gap-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-sm font-semibold text-white cursor-pointer"
          >
            <Save className="w-4 h-4" />
            {saving ? 'Saving Changes...' : 'Save Profile Changes'}
          </button>
        </form>

        {/* Preferences & Account Info */}
        <div className="lg:col-span-5 space-y-5">
          <div className="rounded-2xl bg-[#0D1323] border border-slate-800 p-5 space-y-3.5">
            <h2 className="font-display text-lg font-bold text-white">Audio &amp; Alerts</h2>

            <label className="flex items-center justify-between py-2 cursor-pointer">
              <span className="flex items-center gap-2.5 text-sm text-slate-200">
                <Volume2 className="w-4 h-4 text-blue-400" />
                Sound Effects
              </span>
              <input
                type="checkbox"
                checked={soundOn}
                onChange={(e) => void togglePreference('soundEnabled', e.target.checked)}
                className="w-5 h-5 accent-blue-600"
              />
            </label>

            <label className="flex items-center justify-between py-2 cursor-pointer border-t border-slate-800/80">
              <span className="flex items-center gap-2.5 text-sm text-slate-200">
                <Music className="w-4 h-4 text-violet-400" />
                Ambient Synth Music
              </span>
              <input
                type="checkbox"
                checked={musicOn}
                onChange={(e) => void togglePreference('musicEnabled', e.target.checked)}
                className="w-5 h-5 accent-blue-600"
              />
            </label>

            <label className="flex items-center justify-between py-2 cursor-pointer border-t border-slate-800/80">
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
                className="w-5 h-5 accent-blue-600"
              />
            </label>
          </div>

          <div className="rounded-2xl bg-[#0D1323] border border-slate-800 p-5 space-y-3">
            <h2 className="font-display text-lg font-bold text-white">Account &amp; Version</h2>
            <div className="space-y-1.5 text-xs text-slate-400">
              <div className="flex justify-between">
                <span>Email</span>
                <span className="text-slate-200 truncate max-w-[200px]">
                  {firebaseUser.email}
                </span>
              </div>
              <div className="flex justify-between">
                <span>Player ID</span>
                <span className="font-mono-num text-blue-300 font-bold">
                  {profile.playerId}
                </span>
              </div>
              <div className="flex justify-between">
                <span>Theme</span>
                <span className="text-slate-200">Dark Gaming</span>
              </div>
              <div className="flex justify-between">
                <span>App Version</span>
                <span className="font-mono-num text-emerald-300">
                  v{appSettings.currentVersion} (Latest v{appSettings.latestVersion})
                </span>
              </div>
            </div>

            {appSettings.releaseNotes && (
              <div className="rounded-xl bg-[#090E1B] border border-slate-800 p-3 text-xs text-slate-400">
                {appSettings.releaseNotes}
              </div>
            )}

            <button
              type="button"
              onClick={() => void logout()}
              className="w-full min-h-[44px] flex items-center justify-center gap-2 rounded-xl bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/30 text-sm font-semibold text-rose-300 cursor-pointer"
            >
              <LogOut className="w-4 h-4" />
              Log Out
            </button>
          </div>
        </div>
      </div>

      {/* Info Pages Footer Links */}
      <div className="rounded-2xl bg-[#0D1323] border border-slate-800 p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2 text-xs text-slate-400">
          <Info className="w-4 h-4 text-blue-400" />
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
              className="rounded-lg bg-[#090E1B] border border-slate-800 hover:border-slate-700 px-3 py-1.5 text-xs font-medium text-slate-300 cursor-pointer"
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {activeInfoDoc && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4">
          <div className="w-full max-w-lg rounded-2xl bg-[#0D1323] border border-slate-800 p-6 space-y-4">
            <h3 className="font-display text-xl font-bold text-white">
              {activeInfoDoc === 'about'
                ? 'About TECH QUIZ ARENA'
                : activeInfoDoc === 'team'
                  ? 'Our Team — TEAM HIRUSA'
                  : activeInfoDoc === 'terms'
                    ? 'Terms & Conditions'
                    : 'Privacy Policy'}
            </h3>
            <div className="text-sm text-slate-300 leading-relaxed space-y-2 max-h-64 overflow-y-auto">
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
                  Players must compete fairly using a single verified Google account. Automated scripts, score tampering, or disruptive behavior in custom rooms may result in account suspension.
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
              className="w-full min-h-[44px] rounded-xl bg-blue-600 hover:bg-blue-500 text-sm font-semibold text-white cursor-pointer"
            >
              Close
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
