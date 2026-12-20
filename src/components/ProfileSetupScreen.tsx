import { useEffect, useState } from 'react';
import { motion } from 'motion/react';
import { Check, RefreshCw, Sparkles, Upload, UserCheck } from 'lucide-react';
import { doc, getDoc, serverTimestamp, writeBatch } from 'firebase/firestore';
import { useAuth } from '../context/AuthContext';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import { arenaAudio } from '../lib/audio';
import { uploadImageToImgBB } from '../lib/imgbb';
import {
  GAMING_AVATARS,
  generateCandidatePlayerId,
  getMonthlyResetKey,
  getTodayKey,
  getWeeklyResetKey,
} from '../lib/progression';
import { FIELD_LIMITS } from '../types/arena';

export function ProfileSetupScreen() {
  const { firebaseUser, refreshProfile, logout } = useAuth();
  const [fullName, setFullName] = useState(firebaseUser?.displayName || '');
  const [schoolName, setSchoolName] = useState('');
  const [birthday, setBirthday] = useState('');
  const [playerId, setPlayerId] = useState('');
  const [idStatus, setIdStatus] = useState<'checking' | 'available' | 'taken'>('checking');
  const [selectedAvatar, setSelectedAvatar] = useState(
    firebaseUser?.photoURL || GAMING_AVATARS[0].url
  );
  const [uploadingAvatar, setUploadingAvatar] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [createdSuccess, setCreatedSuccess] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const allocateUniquePlayerId = async () => {
    setIdStatus('checking');
    for (let attempt = 0; attempt < 8; attempt++) {
      const candidate = generateCandidatePlayerId();
      try {
        const snap = await getDoc(doc(db, 'playerIds', candidate));
        if (!snap.exists()) {
          setPlayerId(candidate);
          setIdStatus('available');
          return;
        }
      } catch {
        setPlayerId(candidate);
        setIdStatus('available');
        return;
      }
    }
    setPlayerId(generateCandidatePlayerId());
    setIdStatus('available');
  };

  useEffect(() => {
    void allocateUniquePlayerId();
  }, []);

  if (!firebaseUser) return null;

  const handleAvatarUpload = async (file: File) => {
    setErrorMsg(null);
    setUploadingAvatar(true);
    try {
      const displayUrl = await uploadImageToImgBB(file, { maxDimension: 512, quality: 0.85 });
      setSelectedAvatar(displayUrl);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Avatar upload failed.');
    } finally {
      setUploadingAvatar(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    const trimmedFull = fullName.trim();
    const trimmedSchool = schoolName.trim();
    const trimmedBday = birthday.trim();

    if (trimmedFull.length < FIELD_LIMITS.FULL_NAME_MIN || trimmedFull.length > FIELD_LIMITS.FULL_NAME_MAX) {
      setErrorMsg('Full Name must be between 2 and 80 characters.');
      return;
    }
    if (trimmedSchool.length < FIELD_LIMITS.SCHOOL_NAME_MIN || trimmedSchool.length > FIELD_LIMITS.SCHOOL_NAME_MAX) {
      setErrorMsg('School Name must be between 2 and 120 characters.');
      return;
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(trimmedBday)) {
      setErrorMsg('Please select a valid birthday date.');
      return;
    }
    if (!/^[A-Z0-9]{5}$/.test(playerId)) {
      setErrorMsg('Player ID must be 5 uppercase alphanumeric characters.');
      return;
    }

    setSubmitting(true);
    arenaAudio.playClick();

    try {
      const idLockRef = doc(db, 'playerIds', playerId);
      const lockSnap = await getDoc(idLockRef);
      if (lockSnap.exists()) {
        setIdStatus('taken');
        await allocateUniquePlayerId();
        setErrorMsg('That Player ID was just claimed. A fresh ID was generated—please submit again.');
        setSubmitting(false);
        return;
      }

      const displayName = trimmedFull.slice(0, FIELD_LIMITS.DISPLAY_NAME_MAX);
      const avatarUrl = selectedAvatar.slice(0, 500);
      const batch = writeBatch(db);

      batch.set(idLockRef, {
        uid: firebaseUser.uid,
        createdAt: serverTimestamp(),
      });

      batch.set(doc(db, 'users', firebaseUser.uid), {
        uid: firebaseUser.uid,
        playerId,
        displayName,
        avatarUrl,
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
        lastDailyChallengeDate: getTodayKey(new Date(0)),
        soundEnabled: true,
        musicEnabled: true,
        notificationsEnabled: true,
        isSuspended: false,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      batch.set(doc(db, 'users', firebaseUser.uid, 'private', 'info'), {
        uid: firebaseUser.uid,
        email: firebaseUser.email || '',
        fullName: trimmedFull,
        schoolName: trimmedSchool,
        birthday: trimmedBday,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      batch.set(doc(db, 'leaderboard', firebaseUser.uid), {
        uid: firebaseUser.uid,
        playerId,
        displayName,
        avatarUrl,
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

      await batch.commit();
      arenaAudio.playVictory();
      setCreatedSuccess(true);
      window.setTimeout(() => {
        void refreshProfile();
      }, 1200);
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `users/${firebaseUser.uid}`);
    } finally {
      setSubmitting(false);
    }
  };

  if (createdSuccess) {
    return (
      <div className="min-h-screen arena-backdrop flex items-center justify-center p-6">
        <motion.div
          initial={{ scale: 0.9, opacity: 0 }}
          animate={{ scale: 1, opacity: 1 }}
          className="w-full max-w-md glass-panel-accent rounded-3xl p-8 text-center space-y-4"
        >
          <div className="mx-auto w-16 h-16 rounded-2xl bg-emerald-500/15 border border-emerald-500/40 flex items-center justify-center text-emerald-400">
            <Sparkles className="w-8 h-8" />
          </div>
          <h2 className="font-display text-2xl font-bold text-white">Arena Profile Ready</h2>
          <p className="text-sm text-slate-300">
            Player ID <span className="font-mono-num font-bold text-cyan-400">{playerId}</span> is registered. Entering the Arena...
          </p>
        </motion.div>
      </div>
    );
  }

  const avatarChoices = [
    ...(firebaseUser.photoURL
      ? [{ id: 'google-photo', label: 'Google Photo', url: firebaseUser.photoURL }]
      : []),
    ...GAMING_AVATARS,
  ];

  return (
    <div className="h-[100dvh] scroll-inner md:h-auto md:min-h-screen md:overflow-visible arena-backdrop text-slate-100 py-5 pb-safe px-3 sm:py-8 sm:px-6 flex flex-col md:items-center md:justify-center">
      <motion.div
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        className="w-full max-w-2xl mx-auto my-auto glass-panel-accent rounded-3xl p-5 sm:p-8 space-y-5 sm:space-y-6"
      >
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-white/[0.08] pb-5">
          <div>
            <h1 className="font-display text-2xl font-bold text-white">Create Player Profile</h1>
            <p className="text-sm text-slate-400 mt-1">
              Connected as {firebaseUser.email}
            </p>
          </div>
          <button
            type="button"
            onClick={logout}
            className="text-xs font-medium text-slate-300 hover:text-white px-3.5 py-2 rounded-xl glass-inset hover:border-white/20 transition-colors min-h-[40px] cursor-pointer"
          >
            Switch Account
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-6">
          {/* Unique 5-Char Player ID */}
          <div className="glass-inset rounded-2xl p-4 flex flex-wrap items-center justify-between gap-4">
            <div>
              <div className="text-xs font-medium text-slate-400">Unique 5-Character Player ID</div>
              <div className="mt-1 flex items-center gap-3">
                <span className="font-mono-num text-2xl font-bold tracking-[0.2em] text-cyan-400">
                  {playerId || '.....'}
                </span>
                <span className="text-xs text-emerald-400 flex items-center gap-1">
                  <Check className="w-3.5 h-3.5" />
                  {idStatus === 'checking' ? 'Verifying...' : 'Unique ID Verified'}
                </span>
              </div>
            </div>
            <button
              type="button"
              onClick={() => void allocateUniquePlayerId()}
              className="inline-flex items-center gap-2 rounded-xl bg-slate-800 hover:bg-slate-700 px-3.5 py-2 text-xs font-semibold text-slate-200 transition-colors min-h-[40px] cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              New ID
            </button>
          </div>

          {/* Avatar Picker + ImgBB Custom Avatar Upload */}
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="block text-sm font-medium text-slate-200">
                Choose or Upload Avatar
              </label>
              <label className="inline-flex items-center gap-2 rounded-xl bg-cyan-500/10 hover:bg-cyan-500/20 border border-cyan-500/30 px-3.5 py-2 text-xs font-semibold text-cyan-300 cursor-pointer min-h-[40px]">
                <Upload className="w-3.5 h-3.5" />
                <span>{uploadingAvatar ? 'Uploading...' : 'Upload Custom Photo'}</span>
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
            <div className="grid grid-cols-3 sm:grid-cols-5 gap-3">
              {avatarChoices.map((av) => {
                const active = selectedAvatar === av.url;
                return (
                  <button
                    key={av.id}
                    type="button"
                    onClick={() => {
                      arenaAudio.playClick();
                      setSelectedAvatar(av.url);
                    }}
                    className={`group rounded-xl p-2 border text-center transition-all cursor-pointer ${
                      active
                        ? 'border-cyan-400 bg-cyan-500/10 shadow-[0_0_20px_rgba(6,182,212,0.2)]'
                        : 'border-slate-800 bg-[#070B14]/80 hover:border-slate-700'
                    }`}
                  >
                    <img
                      src={av.url}
                      alt={av.label}
                      referrerPolicy="no-referrer"
                      className="w-14 h-14 mx-auto rounded-lg object-cover"
                    />
                    <div className="mt-1.5 text-[11px] font-medium text-slate-300 truncate">
                      {av.label}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Required Fields */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="sm:col-span-2">
              <label htmlFor="setup-fullname" className="block text-xs font-medium text-slate-300 mb-1.5">
                Full Name
              </label>
              <input
                id="setup-fullname"
                type="text"
                required
                minLength={FIELD_LIMITS.FULL_NAME_MIN}
                maxLength={FIELD_LIMITS.FULL_NAME_MAX}
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder="Enter your full name"
                className="w-full rounded-xl bg-[#070B14]/80 border border-slate-800 focus:border-cyan-500 focus:outline-none px-4 py-3 text-sm text-white placeholder:text-slate-500 min-h-[46px]"
              />
            </div>

            <div>
              <label htmlFor="setup-school" className="block text-xs font-medium text-slate-300 mb-1.5">
                School / Institution Name
              </label>
              <input
                id="setup-school"
                type="text"
                required
                minLength={FIELD_LIMITS.SCHOOL_NAME_MIN}
                maxLength={FIELD_LIMITS.SCHOOL_NAME_MAX}
                value={schoolName}
                onChange={(e) => setSchoolName(e.target.value)}
                placeholder="e.g. Royal College Colombo"
                className="w-full rounded-xl bg-[#070B14]/80 border border-slate-800 focus:border-cyan-500 focus:outline-none px-4 py-3 text-sm text-white placeholder:text-slate-500 min-h-[46px]"
              />
            </div>

            <div>
              <label htmlFor="setup-birthday" className="block text-xs font-medium text-slate-300 mb-1.5">
                Birthday
              </label>
              <input
                id="setup-birthday"
                type="date"
                required
                max={new Date().toISOString().slice(0, 10)}
                value={birthday}
                onChange={(e) => setBirthday(e.target.value)}
                className="w-full rounded-xl bg-[#070B14]/80 border border-slate-800 focus:border-cyan-500 focus:outline-none px-4 py-3 text-sm text-white min-h-[46px]"
              />
            </div>
          </div>

          {errorMsg && (
            <div className="rounded-xl bg-rose-500/10 border border-rose-500/30 px-4 py-3 text-xs text-rose-300">
              {errorMsg}
            </div>
          )}

          <button
            type="submit"
            disabled={submitting || uploadingAvatar}
            className="w-full min-h-[50px] flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-blue-600 to-cyan-500 hover:from-blue-500 hover:to-cyan-400 text-white font-semibold text-sm shadow-lg shadow-cyan-500/20 transition-all disabled:opacity-60 cursor-pointer"
          >
            <UserCheck className="w-4 h-4" />
            {submitting ? 'Creating Player Profile...' : 'Complete Registration'}
          </button>
        </form>
      </motion.div>
    </div>
  );
}
