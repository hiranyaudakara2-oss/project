import { useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  Activity,
  ArrowLeft,
  Bell,
  CalendarClock,
  CheckCircle2,
  Clock,
  Crown,
  Database,
  Edit3,
  FileText,
  KeyRound,
  Layers,
  LogOut,
  Monitor,
  Plus,
  RotateCcw,
  Search,
  ShieldAlert,
  ShieldCheck,
  Tag,
  Trash2,
  Trophy,
  Upload,
  Users,
  Wrench,
} from 'lucide-react';
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
} from 'firebase/firestore';
import { useAuth } from '../context/AuthContext';
import { useServerNow } from '../hooks/useServerNow';
import { arenaAudio } from '../lib/audio';
import { useIsDesktopDevice } from '../lib/device';
import {
  buildResetProfileSnapshot,
  resetAllPlayerRanks,
  resetAllWeeklyRankedLimits,
  resetUserWeeklyRankedLimit,
  type RankResetScope,
} from '../lib/adminRankReset';
import { getWeeklyRankedQuota } from '../lib/progression';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import { uploadImageToImgBB } from '../lib/imgbb';
import { seedStarterArenaContent } from '../lib/seedStarterData';
import { ResetRanksSheet } from './ResetRanksSheet';
import type {
  AdminLog,
  AdminUserRecord,
  ArenaEvent,
  ArenaNotification,
  CustomRoom,
  Difficulty,
  EventParticipant,
  NormalMatch,
  Question,
  RankedSeason,
  Subject,
  UserPrivate,
  UserPublic,
} from '../types/arena';

type AdminTab =
  | 'maintenance'
  | 'quiz'
  | 'events'
  | 'ranked'
  | 'notifications'
  | 'version'
  | 'players'
  | 'logs';

interface AdminDashboardProps {
  onExit: () => void;
  onRanksReset?: (summary: string) => void;
  onViewLeaderboard?: () => void;
}

export function AdminDashboard({
  onExit,
  onRanksReset,
  onViewLeaderboard,
}: AdminDashboardProps) {
  const {
    firebaseUser,
    profile,
    isAdmin,
    appSettings,
    authError,
    loginWithGoogle,
    loginWithEmail,
    logout,
    refreshProfile,
    updateLocalProfile,
  } = useAuth();
  const isDesktop = useIsDesktopDevice();

  const [tab, setTab] = useState<AdminTab>('maintenance');
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const [resetSheetOpen, setResetSheetOpen] = useState(false);
  const [resetSheetScope, setResetSheetScope] = useState<RankResetScope>('ranked_only');
  const [resettingRanks, setResettingRanks] = useState(false);
  const [resettingQuotaUid, setResettingQuotaUid] = useState<string | null>(null);
  const [resettingAllQuotas, setResettingAllQuotas] = useState(false);
  const [confirmResetAllQuotas, setConfirmResetAllQuotas] = useState(false);
  const serverNowMs = useServerNow({ tickMs: 15000 });

  // Email/Password Cloud Admin Login states
  const [adminEmail, setAdminEmail] = useState('');
  const [adminPassword, setAdminPassword] = useState('');
  const [loggingIn, setLoggingIn] = useState(false);

  // Live collections via onSnapshot
  const [subjects, setSubjects] = useState<Subject[]>([]);
  const [questions, setQuestions] = useState<Question[]>([]);
  const [events, setEvents] = useState<ArenaEvent[]>([]);
  const [seasons, setSeasons] = useState<RankedSeason[]>([]);
  const [liveRooms, setLiveRooms] = useState<CustomRoom[]>([]);
  const [notifications, setNotifications] = useState<ArenaNotification[]>([]);
  const [players, setPlayers] = useState<UserPublic[]>([]);
  const [cloudAdmins, setCloudAdmins] = useState<AdminUserRecord[]>([]);
  const [logs, setLogs] = useState<AdminLog[]>([]);

  // Maintenance & Version states
  const [maintMode, setMaintMode] = useState(appSettings.maintenanceMode);
  const [maintMsg, setMaintMsg] = useState(appSettings.maintenanceMessage);
  const [dailyTitle, setDailyTitle] = useState(appSettings.dailyChallengeTitle);
  const [dailySubjectId, setDailySubjectId] = useState(appSettings.dailyChallengeSubjectId);
  const [curVer, setCurVer] = useState(appSettings.currentVersion);
  const [latVer, setLatVer] = useState(appSettings.latestVersion);
  const [relNotes, setRelNotes] = useState(appSettings.releaseNotes);
  const [updAnnouncement, setUpdAnnouncement] = useState(appSettings.updateAnnouncement);

  // Cloud Admin Grant Form
  const [newAdminUid, setNewAdminUid] = useState('');
  const [newAdminEmail, setNewAdminEmail] = useState('');
  const [newAdminName, setNewAdminName] = useState('');

  // Subject form
  const [editingSubjId, setEditingSubjId] = useState<string | null>(null);
  const [subjName, setSubjName] = useState('');
  const [subjDesc, setSubjDesc] = useState('');

  // Question form & filters
  const [editingQId, setEditingQId] = useState<string | null>(null);
  const [qSubjId, setQSubjId] = useState('');
  const [qDiff, setQDiff] = useState<Difficulty>('medium');
  const [qText, setQText] = useState('');
  const [qImageUrl, setQImageUrl] = useState('');
  const [qOptions, setQOptions] = useState<[string, string, string, string]>(['', '', '', '']);
  const [qCorrect, setQCorrect] = useState(0);
  const [qExplanation, setQExplanation] = useState('');
  const [qTime, setQTime] = useState(20);
  const [qXp, setQXp] = useState(20);
  const [qStatus, setQStatus] = useState<'published' | 'draft'>('published');
  const [qEventId, setQEventId] = useState('');
  const [qSearch, setQSearch] = useState('');
  const [qFilterSubj, setQFilterSubj] = useState('all');
  const [qFilterDiff, setQFilterDiff] = useState('all');

  // Event form
  const [editingEventId, setEditingEventId] = useState<string | null>(null);
  const [evtTitle, setEvtTitle] = useState('');
  const [evtDesc, setEvtDesc] = useState('');
  const [evtBanner, setEvtBanner] = useState('');
  const [evtRules, setEvtRules] = useState('One official attempt per player.');
  const [evtReward, setEvtReward] = useState('Exclusive Champion Title + 300 Bonus XP');
  const [evtTimePerQ, setEvtTimePerQ] = useState(20);
  const [evtStart, setEvtStart] = useState(new Date().toISOString().slice(0, 16));
  const [evtEnd, setEvtEnd] = useState(
    new Date(Date.now() + 86400000 * 7).toISOString().slice(0, 16)
  );
  const [evtPublished, setEvtPublished] = useState(true);
  const [selectedEventRoster, setSelectedEventRoster] = useState<{
    title: string;
    participants: EventParticipant[];
  } | null>(null);

  // Ranked Season form
  const [seasonTitle, setSeasonTitle] = useState('Season 2: Cyber Vanguard');
  const [seasonKey, setSeasonKey] = useState('S2-2026');
  const [seasonReward, setSeasonReward] = useState('Top 3 earn Grandmaster Badge & 500 Bonus RP');
  const [seasonActive, setSeasonActive] = useState(true);

  // Notification form
  const [notifTitle, setNotifTitle] = useState('');
  const [notifMsg, setNotifMsg] = useState('');
  const [notifImage, setNotifImage] = useState('');
  const [notifCategory, setNotifCategory] = useState<'announcement' | 'event' | 'update' | 'reward'>('announcement');
  const [notifAudience, setNotifAudience] = useState<'all' | 'ranked' | 'new_players'>('all');
  const [notifExpires, setNotifExpires] = useState(
    new Date(Date.now() + 86400000 * 14).toISOString().slice(0, 16)
  );

  // Player search & inspection
  const [playerSearch, setPlayerSearch] = useState('');
  const [inspectedPlayer, setInspectedPlayer] = useState<{
    pub: UserPublic;
    priv: UserPrivate | null;
    matches: NormalMatch[];
  } | null>(null);

  const [uploadingImage, setUploadingImage] = useState(false);

  // Keep form state synced with live appSettings
  useEffect(() => {
    setMaintMode(appSettings.maintenanceMode);
    setMaintMsg(appSettings.maintenanceMessage);
    setDailyTitle(appSettings.dailyChallengeTitle);
    setDailySubjectId(appSettings.dailyChallengeSubjectId);
    setCurVer(appSettings.currentVersion);
    setLatVer(appSettings.latestVersion);
    setRelNotes(appSettings.releaseNotes);
    setUpdAnnouncement(appSettings.updateAnnouncement);
  }, [appSettings]);

  useEffect(() => {
    if (!toastMsg) return;
    const timer = window.setTimeout(() => setToastMsg(null), 4500);
    return () => window.clearTimeout(timer);
  }, [toastMsg]);

  // Real-time onSnapshot listeners across Admin collections (desktop/laptop only)
  useEffect(() => {
    if (!isAdmin || !isDesktop) return;

    const unsubSubj = onSnapshot(
      query(collection(db, 'subjects'), limit(50)),
      (snap) => {
        const list = snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Subject, 'id'>) }));
        setSubjects(list);
        if (!qSubjId && list.length > 0) setQSubjId(list[0].id);
      },
      () => {}
    );

    const unsubQ = onSnapshot(
      query(collection(db, 'questions'), limit(250)),
      (snap) => {
        setQuestions(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Question, 'id'>) })));
      },
      () => {}
    );

    const unsubEvents = onSnapshot(
      query(collection(db, 'events'), limit(50)),
      (snap) => {
        setEvents(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<ArenaEvent, 'id'>) })));
      },
      () => {}
    );

    const unsubSeasons = onSnapshot(
      query(collection(db, 'rankedSeasons'), limit(20)),
      (snap) => {
        setSeasons(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<RankedSeason, 'id'>) })));
      },
      () => {}
    );

    const unsubRooms = onSnapshot(
      query(collection(db, 'rooms'), limit(40)),
      (snap) => {
        setLiveRooms(
          snap.docs
            .map((d) => ({ id: d.id, ...(d.data() as Omit<CustomRoom, 'id'>) }))
            .sort((a, b) => (b.updatedAt?.toMillis() || 0) - (a.updatedAt?.toMillis() || 0))
        );
      },
      () => {}
    );

    const unsubNotifs = onSnapshot(
      query(collection(db, 'notifications'), orderBy('createdAt', 'desc'), limit(50)),
      (snap) => {
        setNotifications(
          snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<ArenaNotification, 'id'>) }))
        );
      },
      () => {}
    );

    const unsubPlayers = onSnapshot(
      query(collection(db, 'users'), limit(120)),
      (snap) => {
        setPlayers(snap.docs.map((d) => d.data() as UserPublic));
      },
      () => {}
    );

    const unsubAdmins = onSnapshot(
      query(collection(db, 'admins'), limit(30)),
      (snap) => {
        setCloudAdmins(snap.docs.map((d) => d.data() as AdminUserRecord));
      },
      () => {}
    );

    const unsubLogs = onSnapshot(
      query(collection(db, 'adminLogs'), orderBy('createdAt', 'desc'), limit(60)),
      (snap) => {
        setLogs(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<AdminLog, 'id'>) })));
      },
      () => {}
    );

    return () => {
      unsubSubj();
      unsubQ();
      unsubEvents();
      unsubSeasons();
      unsubRooms();
      unsubNotifs();
      unsubPlayers();
      unsubAdmins();
      unsubLogs();
    };
  }, [isAdmin, isDesktop, qSubjId]);

  const writeAuditLog = async (action: string, targetId: string, details: string) => {
    if (!firebaseUser) return;
    await addDoc(collection(db, 'adminLogs'), {
      adminUid: firebaseUser.uid,
      adminEmail: firebaseUser.email || '',
      action,
      targetId: targetId || 'global',
      details: details.slice(0, 400),
      createdAt: serverTimestamp(),
    }).catch(() => {});
  };

  const handleImgBBUpload = async (file: File, onUrl: (url: string) => void) => {
    setErrorMsg(null);
    setStatusMsg(null);
    setUploadingImage(true);
    try {
      const displayUrl = await uploadImageToImgBB(file, { maxDimension: 1280, quality: 0.84 });
      onUrl(displayUrl);
      setStatusMsg('Image compressed & uploaded to ImgBB successfully.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'ImgBB upload failed.');
    } finally {
      setUploadingImage(false);
    }
  };

  const filteredQuestions = useMemo(() => {
    return questions.filter((q) => {
      if (qFilterSubj !== 'all' && q.subjectId !== qFilterSubj) return false;
      if (qFilterDiff !== 'all' && q.difficulty !== qFilterDiff) return false;
      if (qSearch.trim()) {
        const s = qSearch.toLowerCase();
        if (!q.questionText.toLowerCase().includes(s) && !q.subjectName.toLowerCase().includes(s)) {
          return false;
        }
      }
      return true;
    });
  }, [questions, qFilterSubj, qFilterDiff, qSearch]);

  const filteredPlayers = useMemo(() => {
    if (!playerSearch.trim()) return players;
    const s = playerSearch.toLowerCase();
    return players.filter(
      (p) =>
        p.displayName.toLowerCase().includes(s) ||
        p.playerId.toLowerCase().includes(s)
    );
  }, [players, playerSearch]);

  // --- 0. Strict Desktop/Laptop Restriction (>= 1024px) ---
  if (!isDesktop) {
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
            onClick={onExit}
            className="w-full min-h-[46px] rounded-xl btn-arena-primary text-sm font-semibold text-white cursor-pointer active:scale-[0.97] transition-transform"
          >
            Return to Game Home
          </button>
        </motion.div>
      </div>
    );
  }

  // --- 1. Cross-Device Cloud Admin Authentication Gate ---
  if (!isAdmin) {
    const handleEmailLogin = async (e: React.FormEvent) => {
      e.preventDefault();
      setErrorMsg(null);
      setLoggingIn(true);
      try {
        await loginWithEmail(adminEmail, adminPassword);
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : 'Admin sign-in failed.');
      } finally {
        setLoggingIn(false);
      }
    };

    return (
      <div className="h-[100dvh] overflow-hidden arena-backdrop text-slate-100 flex items-center justify-center p-4 sm:p-6 pt-safe pb-safe">
        <div className="w-full max-w-md max-h-full scroll-inner glass-panel-accent rounded-3xl p-6 sm:p-8 space-y-4 sm:space-y-5">
          <div className="text-center space-y-2">
            <ShieldAlert className="w-10 h-10 text-cyan-400 mx-auto" />
            <h1 className="font-display text-xl font-bold text-white">Cloud Admin Login</h1>
            <p className="text-xs text-slate-400 leading-relaxed">
              Sign in from any laptop or desktop using an authorized Firebase Admin account verified against the cloud <span className="font-mono text-cyan-300">admins</span> collection.
            </p>
          </div>

          {firebaseUser && !firebaseUser.isAnonymous && (
            <div className="rounded-xl bg-amber-500/10 border border-amber-500/30 p-3 text-xs text-amber-200 space-y-1">
              <div>
                Signed in as <strong>{firebaseUser.email || 'Unknown'}</strong>, which is not yet authorized in <code className="font-mono">admins</code>.
              </div>
              <div className="font-mono text-[11px] text-amber-300 break-all">
                UID: {firebaseUser.uid}
              </div>
            </div>
          )}

          {(errorMsg || authError) && (
            <div className="rounded-xl bg-rose-500/10 border border-rose-500/30 px-4 py-3 text-xs text-rose-300">
              {errorMsg || authError}
            </div>
          )}

          <form onSubmit={handleEmailLogin} className="space-y-3">
            <div>
              <label className="block text-xs text-slate-400 mb-1">Admin Email</label>
              <input
                type="email"
                required
                value={adminEmail}
                onChange={(e) => setAdminEmail(e.target.value)}
                placeholder="admin@example.com"
                className="w-full rounded-xl bg-[#070B14] border border-slate-800 px-3.5 py-2.5 text-sm text-white focus:outline-none focus:border-cyan-500"
              />
            </div>
            <div>
              <label className="block text-xs text-slate-400 mb-1">Password</label>
              <input
                type="password"
                required
                value={adminPassword}
                onChange={(e) => setAdminPassword(e.target.value)}
                placeholder="••••••••"
                className="w-full rounded-xl bg-[#070B14] border border-slate-800 px-3.5 py-2.5 text-sm text-white focus:outline-none focus:border-cyan-500"
              />
            </div>
            <button
              type="submit"
              disabled={loggingIn}
              className="w-full min-h-[46px] flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-blue-600 to-cyan-500 hover:from-blue-500 hover:to-cyan-400 text-sm font-semibold text-white cursor-pointer disabled:opacity-60"
            >
              <KeyRound className="w-4 h-4" />
              {loggingIn ? 'Verifying Cloud Credentials...' : 'Sign In with Email & Password'}
            </button>
          </form>

          <div className="relative flex py-1 items-center">
            <div className="flex-grow border-t border-slate-800" />
            <span className="flex-shrink mx-3 text-[11px] font-medium text-slate-500 uppercase">or</span>
            <div className="flex-grow border-t border-slate-800" />
          </div>

          <button
            type="button"
            onClick={() => void loginWithGoogle()}
            className="w-full min-h-[46px] rounded-xl bg-white hover:bg-slate-100 text-sm font-semibold text-slate-900 cursor-pointer shadow-lg"
          >
            Sign In with Google
          </button>

          <div className="flex gap-2">
            {firebaseUser && (
              <button
                type="button"
                onClick={() => void logout()}
                className="flex-1 min-h-[42px] rounded-xl border border-slate-700 hover:border-slate-600 text-xs font-semibold text-slate-300 cursor-pointer"
              >
                Switch Account
              </button>
            )}
            <button
              type="button"
              onClick={onExit}
              className="flex-1 min-h-[42px] rounded-xl bg-slate-800 hover:bg-slate-700 text-xs font-semibold text-white cursor-pointer"
            >
              Return to Game Home
            </button>
          </div>
        </div>
      </div>
    );
  }

  // --- Handlers ---
  const handleSaveGlobalSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      await setDoc(doc(db, 'appSettings', 'global'), {
        maintenanceMode: maintMode,
        maintenanceMessage: maintMsg.slice(0, 300),
        currentVersion: curVer.slice(0, 30),
        latestVersion: latVer.slice(0, 30),
        releaseNotes: relNotes.slice(0, 600),
        updateAnnouncement: updAnnouncement.slice(0, 300),
        dailyChallengeTitle: dailyTitle.slice(0, 120),
        dailyChallengeSubjectId: dailySubjectId.slice(0, 128),
        updatedBy: firebaseUser?.email || 'admin',
        updatedAt: serverTimestamp(),
      });
      await writeAuditLog(
        'UPDATE_GLOBAL_SETTINGS',
        'global',
        `Maintenance=${maintMode}, Version=${curVer}`
      );
      setStatusMsg('Global settings saved and pushed live to all connected devices.');
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, 'appSettings/global');
    }
  };

  const handleGrantAdmin = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setStatusMsg(null);
    const uid = newAdminUid.trim();
    const email = newAdminEmail.trim().toLowerCase();
    if (!uid || !email) return;
    try {
      await setDoc(doc(db, 'admins', uid), {
        uid,
        email,
        displayName: newAdminName.trim() || 'Authorized Admin',
        role: 'admin',
        createdAt: serverTimestamp(),
      });
      await writeAuditLog('GRANT_ADMIN', uid, `Authorized admin ${email}`);
      setNewAdminUid('');
      setNewAdminEmail('');
      setNewAdminName('');
      setStatusMsg(`Granted Cloud Admin role to ${email}.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to authorize admin UID.');
    }
  };

  const handleSeedStarter = async () => {
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const res = await seedStarterArenaContent(firebaseUser?.email || 'admin');
      await writeAuditLog(
        'SEED_STARTER_BANK',
        'subjects_questions',
        `Created ${res.subjectsCreated} subjects and ${res.questionsCreated} questions.`
      );
      setStatusMsg(
        res.subjectsCreated > 0
          ? `Seeded ${res.subjectsCreated} subjects and ${res.questionsCreated} questions!`
          : 'Subjects already exist; global settings verified.'
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Seed failed.');
    }
  };

  const handleSaveSubject = async (e: React.FormEvent) => {
    e.preventDefault();
    if (subjName.trim().length < 2) return;
    try {
      if (editingSubjId) {
        await updateDoc(doc(db, 'subjects', editingSubjId), {
          name: subjName.trim().slice(0, 60),
          description: subjDesc.trim().slice(0, 240),
          updatedAt: serverTimestamp(),
        });
        await writeAuditLog('EDIT_SUBJECT', editingSubjId, subjName.trim());
      } else {
        const ref = await addDoc(collection(db, 'subjects'), {
          name: subjName.trim().slice(0, 60),
          description: subjDesc.trim().slice(0, 240),
          icon: 'cpu',
          isActive: true,
          questionCount: 0,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        await writeAuditLog('CREATE_SUBJECT', ref.id, subjName.trim());
      }
      setEditingSubjId(null);
      setSubjName('');
      setSubjDesc('');
      setStatusMsg('Subject saved & synced.');
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, 'subjects');
    }
  };

  const handleDeleteSubject = async (id: string) => {
    await deleteDoc(doc(db, 'subjects', id));
    await writeAuditLog('DELETE_SUBJECT', id, 'Deleted subject');
  };

  const handleSaveQuestion = async (e: React.FormEvent) => {
    e.preventDefault();
    const subj = subjects.find((s) => s.id === qSubjId);
    if (!subj || qText.trim().length < 5 || qOptions.some((o) => !o.trim())) {
      setErrorMsg('Select a subject, enter question text, and fill all 4 options.');
      return;
    }

    const payload = {
      subjectId: subj.id,
      subjectName: subj.name,
      difficulty: qDiff,
      questionText: qText.trim().slice(0, 600),
      imageUrl: qImageUrl.trim().slice(0, 500),
      options: qOptions.map((o) => o.trim().slice(0, 200)) as [string, string, string, string],
      correctIndex: qCorrect,
      explanation: qExplanation.trim().slice(0, 500),
      timeLimitSec: Number(qTime) || 20,
      xpValue: Number(qXp) || 20,
      status: qStatus,
      eventId: qEventId.trim(),
      updatedAt: serverTimestamp(),
    };

    try {
      if (editingQId) {
        await updateDoc(doc(db, 'questions', editingQId), payload);
        await writeAuditLog('EDIT_QUESTION', editingQId, qText.slice(0, 80));
      } else {
        const ref = await addDoc(collection(db, 'questions'), {
          ...payload,
          createdAt: serverTimestamp(),
        });
        await writeAuditLog('CREATE_QUESTION', ref.id, qText.slice(0, 80));
      }
      setEditingQId(null);
      setQText('');
      setQImageUrl('');
      setQOptions(['', '', '', '']);
      setQExplanation('');
      setQEventId('');
      setStatusMsg('Question saved & synced live.');
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, 'questions');
    }
  };

  const handleDeleteQuestion = async (id: string) => {
    await deleteDoc(doc(db, 'questions', id));
    await writeAuditLog('DELETE_QUESTION', id, 'Deleted question');
  };

  const handleSaveEvent = async (e: React.FormEvent) => {
    e.preventDefault();
    if (evtTitle.trim().length < 3) return;
    const linkedQIds = questions
      .filter((q) => (editingEventId ? q.eventId === editingEventId : false))
      .map((q) => q.id);

    const payload = {
      title: evtTitle.trim().slice(0, 100),
      description: evtDesc.trim().slice(0, 600),
      bannerUrl: evtBanner.trim().slice(0, 500),
      rulesText: evtRules.trim().slice(0, 400),
      rewardText: evtReward.trim().slice(0, 200),
      questionIds: linkedQIds.length > 0 ? linkedQIds : questions.slice(0, 10).map((q) => q.id),
      timePerQuestion: Number(evtTimePerQ) || 20,
      isPublished: evtPublished,
      startAt: Timestamp.fromDate(new Date(evtStart)),
      endAt: Timestamp.fromDate(new Date(evtEnd)),
      updatedAt: serverTimestamp(),
    };

    if (editingEventId) {
      await updateDoc(doc(db, 'events', editingEventId), payload);
      await writeAuditLog('EDIT_EVENT', editingEventId, evtTitle);
    } else {
      const ref = await addDoc(collection(db, 'events'), {
        ...payload,
        createdAt: serverTimestamp(),
      });
      await writeAuditLog('CREATE_EVENT', ref.id, evtTitle);
    }
    setEditingEventId(null);
    setEvtTitle('');
    setEvtDesc('');
    setEvtBanner('');
    setStatusMsg('Event tournament saved & synced.');
  };

  const handleViewEventParticipants = async (evt: ArenaEvent) => {
    const snap = await getDocs(
      query(collection(db, 'eventParticipants'), where('eventId', '==', evt.id), limit(50))
    );
    setSelectedEventRoster({
      title: evt.title,
      participants: snap.docs
        .map((d) => ({ id: d.id, ...(d.data() as Omit<EventParticipant, 'id'>) }))
        .sort((a, b) => b.score - a.score),
    });
  };

  const handleCreateSeason = async (e: React.FormEvent) => {
    e.preventDefault();
    if (seasonTitle.trim().length < 2) return;
    const ref = await addDoc(collection(db, 'rankedSeasons'), {
      title: seasonTitle.trim().slice(0, 80),
      seasonKey: seasonKey.trim().slice(0, 20),
      rewardSummary: seasonReward.trim().slice(0, 240),
      isActive: seasonActive,
      startAt: Timestamp.now(),
      endAt: Timestamp.fromMillis(Date.now() + 86400000 * 30),
    });
    await writeAuditLog('CREATE_RANKED_SEASON', ref.id, seasonTitle.trim());
    setStatusMsg('Ranked Season saved.');
  };

  const handleCreateNotification = async (e: React.FormEvent) => {
    e.preventDefault();
    if (notifTitle.trim().length < 2 || notifMsg.trim().length < 2) return;
    const ref = await addDoc(collection(db, 'notifications'), {
      title: notifTitle.trim().slice(0, 100),
      message: notifMsg.trim().slice(0, 600),
      imageUrl: notifImage.trim().slice(0, 500),
      category: notifCategory,
      targetAudience: notifAudience,
      isPublished: true,
      publishAt: serverTimestamp(),
      expiresAt: Timestamp.fromDate(new Date(notifExpires)),
      createdAt: serverTimestamp(),
    });
    await writeAuditLog('CREATE_NOTIFICATION', ref.id, notifTitle);
    setNotifTitle('');
    setNotifMsg('');
    setNotifImage('');
    setStatusMsg('Notification published live to all players.');
  };

  const handleInspectPlayer = async (pub: UserPublic) => {
    const [privSnap, matchSnap] = await Promise.all([
      getDoc(doc(db, 'users', pub.uid, 'private', 'info')).catch(() => null),
      getDocs(
        query(collection(db, 'normalMatches'), where('uid', '==', pub.uid), limit(10))
      ).catch(() => null),
    ]);

    setInspectedPlayer({
      pub,
      priv: privSnap?.exists() ? (privSnap.data() as UserPrivate) : null,
      matches: matchSnap
        ? matchSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<NormalMatch, 'id'>) }))
        : [],
    });
  };

  const handleToggleSuspend = async (p: UserPublic) => {
    const nextSuspended = !p.isSuspended;
    await updateDoc(doc(db, 'users', p.uid), {
      isSuspended: nextSuspended,
      updatedAt: serverTimestamp(),
    });
    await writeAuditLog(
      nextSuspended ? 'SUSPEND_PLAYER' : 'RESTORE_PLAYER',
      p.uid,
      `${p.displayName} (${p.playerId})`
    );
    setStatusMsg(
      nextSuspended ? `Suspended ${p.displayName}` : `Restored ${p.displayName}`
    );
  };

  const openResetSheet = (scope: RankResetScope = 'ranked_only') => {
    arenaAudio.playClick();
    setErrorMsg(null);
    setResetSheetScope(scope);
    setResetSheetOpen(true);
  };

  const handleConfirmResetRanks = async (scope: RankResetScope) => {
    if (!firebaseUser) return;
    setResettingRanks(true);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const result = await resetAllPlayerRanks(scope, {
        uid: firebaseUser.uid,
        email: firebaseUser.email,
      });

      if (profile) {
        updateLocalProfile(buildResetProfileSnapshot(profile, scope));
      }
      await refreshProfile().catch(() => {});

      const summary =
        scope === 'full'
          ? `Full reset complete: ${result.usersReset} players & ${result.leaderboardReset} leaderboard rows cleared.`
          : `Ranked points reset to 0 for ${result.usersReset} players & ${result.leaderboardReset} leaderboard rows.`;

      setResetSheetOpen(false);
      setToastMsg(summary);
      setStatusMsg(summary);
      onRanksReset?.(summary);
    } catch (err) {
      setResetSheetOpen(false);
      setErrorMsg(
        err instanceof Error
          ? err.message.includes('Missing or insufficient permissions')
            ? 'Permission denied while resetting ranks. Verify your admin role in Firestore.'
            : err.message
          : 'Failed to reset player ranks.'
      );
    } finally {
      setResettingRanks(false);
    }
  };

  const handleResetUserQuota = async (p: UserPublic) => {
    if (!firebaseUser) return;
    setResettingQuotaUid(p.uid);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const { weeklyResetKey } = await resetUserWeeklyRankedLimit(
        { uid: p.uid, displayName: p.displayName, playerId: p.playerId },
        { uid: firebaseUser.uid, email: firebaseUser.email },
        serverNowMs
      );
      if (profile && profile.uid === p.uid) {
        updateLocalProfile({
          ...profile,
          weeklyMatchesPlayed: 0,
          weeklyResetKey,
        });
      }
      if (inspectedPlayer && inspectedPlayer.pub.uid === p.uid) {
        setInspectedPlayer({
          ...inspectedPlayer,
          pub: { ...inspectedPlayer.pub, weeklyMatchesPlayed: 0, weeklyResetKey },
        });
      }
      const msg = `Reset weekly ranked quota to 3/3 for ${p.displayName}.`;
      setToastMsg(msg);
      setStatusMsg(msg);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to reset player quota.');
    } finally {
      setResettingQuotaUid(null);
    }
  };

  const handleResetAllQuotas = async () => {
    if (!firebaseUser) return;
    setResettingAllQuotas(true);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const result = await resetAllWeeklyRankedLimits(
        { uid: firebaseUser.uid, email: firebaseUser.email },
        serverNowMs
      );
      if (profile) {
        updateLocalProfile({
          ...profile,
          weeklyMatchesPlayed: 0,
          weeklyResetKey: result.weeklyResetKey,
        });
      }
      await refreshProfile().catch(() => {});
      setConfirmResetAllQuotas(false);
      const msg = `Weekly ranked quota restored to 3/3 for ${result.usersReset} players.`;
      setToastMsg(msg);
      setStatusMsg(msg);
    } catch (err) {
      setConfirmResetAllQuotas(false);
      setErrorMsg(err instanceof Error ? err.message : 'Failed to reset weekly ranked quotas.');
    } finally {
      setResettingAllQuotas(false);
    }
  };

  const navItems: Array<[AdminTab, string, string, typeof Wrench]> = [
    ['maintenance', 'Setup & Admins', 'Overview', Wrench],
    ['ranked', 'Rank & Live Rooms', 'Ranks', Activity],
    ['quiz', 'Quiz & Subjects', 'Quiz', Layers],
    ['events', 'Event Tournaments', 'Events', CalendarClock],
    ['notifications', 'Notifications', 'Alerts', Bell],
    ['version', 'App Version', 'Version', Tag],
    ['players', 'Player Management', 'Players', Users],
    ['logs', 'Audit Logs', 'Logs', FileText],
  ];

  const resetRanksCard = (
    <div className="rounded-2xl bg-gradient-to-br from-rose-950/55 via-[#120d1b]/90 to-[#0B1221]/90 backdrop-blur-xl border border-rose-500/35 p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3.5 shadow-[0_0_24px_rgba(244,63,94,0.08)]">
      <div className="space-y-1 min-w-0">
        <div className="flex items-center gap-2 text-rose-300 font-display text-base sm:text-lg font-bold">
          <RotateCcw className="w-4 h-4 sm:w-5 sm:h-5 text-rose-400 shrink-0" />
          <span>Reset All Player Ranks</span>
        </div>
        <p className="text-xs text-slate-300/90 leading-relaxed">
          Clear competitive RP (or full XP, levels &amp; scores) across {players.length} registered players and refresh the live leaderboard immediately.
        </p>
      </div>
      <div className="flex items-center gap-2 shrink-0">
        <button
          type="button"
          onClick={() => openResetSheet('ranked_only')}
          className="w-full sm:w-auto min-h-[44px] inline-flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-rose-600 to-red-600 hover:from-rose-500 hover:to-red-500 border border-rose-400/30 px-4 sm:px-5 py-2.5 text-xs font-bold text-white shadow-[0_6px_20px_-4px_rgba(244,63,94,0.55)] cursor-pointer active:scale-[0.98] transition-all"
        >
          <RotateCcw className="w-4 h-4" />
          <span>Reset Ranks</span>
        </button>
      </div>
    </div>
  );

  return (
    <div className="h-[100dvh] overflow-hidden arena-backdrop text-slate-100 flex flex-col md:flex-row">
      {/* Mobile Compact Sticky Top App Bar (56px + safe area) */}
      <header className="md:hidden shrink-0 z-30 bg-[#070B14]/88 backdrop-blur-2xl border-b border-white/[0.08] pt-safe">
        <div className="h-14 px-3 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <button
              type="button"
              onClick={onExit}
              aria-label="Exit Admin Console"
              className="inline-flex items-center justify-center w-10 h-10 rounded-xl glass-inset text-slate-200 active:scale-95 cursor-pointer shrink-0"
            >
              <ArrowLeft className="w-4 h-4" />
            </button>
            <div className="min-w-0">
              <div className="font-display text-sm font-extrabold text-white truncate">
                Admin <span className="text-cyan-400">Console</span>
              </div>
              <div className="text-[10px] text-slate-400 truncate">
                {firebaseUser?.email}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => openResetSheet('ranked_only')}
              className="inline-flex items-center gap-1.5 rounded-xl bg-rose-500/18 hover:bg-rose-500/28 border border-rose-500/45 px-2.5 min-h-[38px] text-[11px] font-bold text-rose-200 active:scale-95 cursor-pointer"
              title="Reset Ranks"
            >
              <RotateCcw className="w-3.5 h-3.5 text-rose-400" />
              <span>Reset</span>
            </button>
            <button
              type="button"
              onClick={() => void logout()}
              aria-label="Sign Out"
              className="inline-flex items-center justify-center w-9 h-9 rounded-xl glass-inset text-slate-300 active:scale-95 cursor-pointer"
              title="Sign Out"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Mobile Segmented Tab Strip */}
        <nav
          aria-label="Admin sections"
          className="flex items-center gap-1.5 overflow-x-auto no-scrollbar px-3 pb-2.5 pt-0.5"
        >
          {navItems.map(([id, , shortLabel, Icon]) => (
            <button
              key={id}
              type="button"
              onClick={() => {
                arenaAudio.playClick();
                setTab(id);
              }}
              className={`shrink-0 inline-flex items-center gap-1.5 rounded-xl px-3 min-h-[36px] text-xs font-semibold transition-all cursor-pointer ${
                tab === id
                  ? 'btn-arena-primary text-white'
                  : 'bg-white/[0.04] border border-white/[0.06] text-slate-300'
              }`}
            >
              <Icon className="w-3.5 h-3.5 shrink-0" />
              <span>{shortLabel}</span>
            </button>
          ))}
        </nav>
      </header>

      {/* Desktop Admin Sidebar */}
      <aside className="hidden md:flex sticky top-0 h-screen w-64 shrink-0 bg-[#070B14]/82 backdrop-blur-2xl border-r border-white/[0.08] p-5 flex-col justify-between overflow-y-auto">
        <div className="space-y-6">
          <div>
            <div className="text-xs font-semibold text-cyan-400 uppercase tracking-wider">
              Cloud Admin Console
            </div>
            <div className="font-display text-lg font-extrabold text-white mt-0.5">
              TECH QUIZ <span className="text-cyan-400">ARENA</span>
            </div>
            <div className="text-[11px] text-slate-400 truncate mt-0.5">
              {firebaseUser?.email}
            </div>
          </div>

          <nav className="space-y-1">
            {navItems.map(([id, label, , Icon]) => (
              <button
                key={id}
                type="button"
                onClick={() => {
                  arenaAudio.playClick();
                  setTab(id);
                }}
                className={`w-full flex items-center gap-3 rounded-xl px-3.5 py-2.5 text-sm font-medium transition-all cursor-pointer ${
                  tab === id
                    ? 'btn-arena-primary text-white'
                    : 'text-slate-300 hover:bg-white/[0.05] hover:text-white'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span className="truncate">{label}</span>
              </button>
            ))}
          </nav>
        </div>

        <div className="space-y-2 mt-4 shrink-0">
          <button
            type="button"
            onClick={() => openResetSheet('ranked_only')}
            className="w-full flex items-center justify-center gap-2 rounded-xl bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/40 py-2.5 text-xs font-bold text-rose-200 cursor-pointer transition-colors"
          >
            <RotateCcw className="w-3.5 h-3.5 text-rose-400" />
            Reset Ranks
          </button>
          <button
            type="button"
            onClick={onExit}
            className="w-full flex items-center justify-center gap-2 rounded-xl glass-inset hover:border-cyan-400/45 py-2.5 text-xs font-semibold text-slate-200 cursor-pointer transition-colors"
          >
            <ArrowLeft className="w-4 h-4" />
            Exit to Player View
          </button>
        </div>
      </aside>

      {/* Main Admin Workspace (Strictly Inner Scroll on Mobile & Desktop) */}
      <main className="flex-1 min-h-0 scroll-inner p-3.5 pb-6 md:p-8 max-w-6xl w-full space-y-4 md:space-y-6 pb-safe">
        {statusMsg && (
          <div className="rounded-xl bg-emerald-500/10 border border-emerald-500/40 px-3.5 py-2.5 text-xs text-emerald-300 flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span className="min-w-0 break-words">{statusMsg}</span>
          </div>
        )}
        {errorMsg && (
          <div className="rounded-xl bg-rose-500/10 border border-rose-500/40 px-3.5 py-2.5 text-xs text-rose-300">
            {errorMsg}
          </div>
        )}

        {/* 1. MAINTENANCE, RANK RESET, STARTER SEED & CLOUD ADMINS */}
        {tab === 'maintenance' && (
          <div className="space-y-4 md:space-y-6">
            {resetRanksCard}

            {/* Quick Stats Strip */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 md:gap-3">
              {[
                ['Players', players.length, 'text-cyan-300'],
                ['Questions', questions.length, 'text-blue-300'],
                ['Live Rooms', liveRooms.length, 'text-emerald-300'],
                ['Events', events.length, 'text-amber-300'],
              ].map(([label, val, color]) => (
                <div
                  key={String(label)}
                  className="rounded-2xl glass-panel p-3.5 flex flex-col gap-0.5"
                >
                  <span className="text-[11px] text-slate-400">{label}</span>
                  <span className={`font-mono-num text-xl font-extrabold ${color}`}>
                    {val}
                  </span>
                </div>
              ))}
            </div>

            <div className="rounded-2xl bg-[#0B1221]/85 backdrop-blur-xl border border-cyan-500/20 p-4 sm:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-3 sm:gap-4">
              <div>
                <h2 className="font-display text-lg sm:text-xl font-bold text-white flex items-center gap-2">
                  <Database className="w-5 h-5 text-cyan-400 shrink-0" />
                  Starter Tech Question Bank
                </h2>
                <p className="text-xs text-slate-400 mt-1">
                  Populate 3 subjects, 30 published tech questions, Season 1 ranked config, and a launch event if the database is empty.
                </p>
              </div>
              <button
                type="button"
                onClick={() => void handleSeedStarter()}
                className="w-full sm:w-auto min-h-[44px] rounded-xl bg-gradient-to-r from-blue-600 to-cyan-500 hover:from-blue-500 hover:to-cyan-400 px-5 py-2.5 text-xs font-semibold text-white shrink-0 cursor-pointer"
              >
                Seed Starter Content
              </button>
            </div>

            <form
              onSubmit={handleSaveGlobalSettings}
              className="rounded-2xl bg-[#0B1221]/85 backdrop-blur-xl border border-cyan-500/20 p-6 space-y-4"
            >
              <h2 className="font-display text-xl font-bold text-white">
                Global Maintenance Mode &amp; Daily Challenge
              </h2>

              <label className="flex items-center justify-between rounded-xl bg-[#070B14] border border-slate-800 p-4 cursor-pointer">
                <div>
                  <div className="text-sm font-semibold text-white">
                    Enable Global Maintenance Mode
                  </div>
                  <div className="text-xs text-slate-400">
                    Immediately locks player access across all browsers and devices while keeping Admin Console open.
                  </div>
                </div>
                <input
                  type="checkbox"
                  checked={maintMode}
                  onChange={(e) => setMaintMode(e.target.checked)}
                  className="w-5 h-5 accent-rose-500"
                />
              </label>

              <div>
                <label className="block text-xs text-slate-400 mb-1">Maintenance Message</label>
                <textarea
                  rows={2}
                  value={maintMsg}
                  onChange={(e) => setMaintMsg(e.target.value)}
                  className="w-full rounded-xl bg-[#070B14] border border-slate-800 px-4 py-2.5 text-sm text-white"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 sm:gap-4">
                <div>
                  <label className="block text-xs text-slate-400 mb-1">Daily Challenge Title</label>
                  <input
                    type="text"
                    value={dailyTitle}
                    onChange={(e) => setDailyTitle(e.target.value)}
                    className="w-full rounded-xl bg-[#070B14] border border-slate-800 px-4 py-2.5 text-sm text-white"
                  />
                </div>
                <div>
                  <label className="block text-xs text-slate-400 mb-1">Featured Subject</label>
                  <select
                    value={dailySubjectId}
                    onChange={(e) => setDailySubjectId(e.target.value)}
                    className="w-full rounded-xl bg-[#070B14] border border-slate-800 px-4 py-2.5 text-sm text-white"
                  >
                    <option value="">Any Published Subject</option>
                    {subjects.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <button
                type="submit"
                className="rounded-xl bg-gradient-to-r from-blue-600 to-cyan-500 hover:from-blue-500 hover:to-cyan-400 px-6 py-2.5 text-sm font-semibold text-white cursor-pointer"
              >
                Save Global Configuration
              </button>
            </form>

            {/* Authorized Cloud Admins Manager */}
            <div className="rounded-2xl bg-[#0B1221]/85 backdrop-blur-xl border border-cyan-500/20 p-6 space-y-4">
              <h2 className="font-display text-xl font-bold text-white flex items-center gap-2">
                <ShieldCheck className="w-5 h-5 text-cyan-400" />
                Authorized Cloud Admins ({cloudAdmins.length})
              </h2>
              <form onSubmit={handleGrantAdmin} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-3">
                <input
                  type="text"
                  required
                  placeholder="Firebase Auth UID"
                  value={newAdminUid}
                  onChange={(e) => setNewAdminUid(e.target.value)}
                  className="rounded-xl bg-[#070B14] border border-slate-800 px-3 py-2 text-xs text-white font-mono"
                />
                <input
                  type="email"
                  required
                  placeholder="Admin Email"
                  value={newAdminEmail}
                  onChange={(e) => setNewAdminEmail(e.target.value)}
                  className="rounded-xl bg-[#070B14] border border-slate-800 px-3 py-2 text-xs text-white"
                />
                <input
                  type="text"
                  placeholder="Display Name"
                  value={newAdminName}
                  onChange={(e) => setNewAdminName(e.target.value)}
                  className="rounded-xl bg-[#070B14] border border-slate-800 px-3 py-2 text-xs text-white"
                />
                <button
                  type="submit"
                  className="rounded-xl bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-semibold text-xs px-4 py-2 cursor-pointer"
                >
                  Authorize Admin UID
                </button>
              </form>

              <div className="space-y-2">
                {cloudAdmins.map((adm) => (
                  <div
                    key={adm.uid}
                    className="flex items-center justify-between rounded-xl bg-[#070B14] border border-slate-800 px-4 py-3 text-xs"
                  >
                    <div>
                      <div className="font-semibold text-white">
                        {adm.displayName} · <span className="text-cyan-300">{adm.email}</span>
                      </div>
                      <div className="font-mono text-slate-400 text-[11px]">{adm.uid}</div>
                    </div>
                    {adm.uid !== firebaseUser?.uid && (
                      <button
                        type="button"
                        onClick={() => void deleteDoc(doc(db, 'admins', adm.uid))}
                        className="p-2 rounded-lg bg-slate-800 hover:bg-rose-600/30 text-rose-400 cursor-pointer"
                        title="Revoke admin access"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* 2. QUIZ & SUBJECT MANAGEMENT */}
        {tab === 'quiz' && (
          <div className="space-y-6">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 md:gap-6">
              <form
                onSubmit={handleSaveSubject}
                className="lg:col-span-5 rounded-2xl bg-[#0B1221]/85 backdrop-blur-xl border border-cyan-500/20 p-4 sm:p-5 space-y-3 h-fit"
              >
                <h2 className="font-display text-lg font-bold text-white">
                  {editingSubjId ? 'Edit Subject' : 'Add New Subject'}
                </h2>
                <input
                  type="text"
                  required
                  placeholder="Subject Name (e.g. Cloud Architecture)"
                  value={subjName}
                  onChange={(e) => setSubjName(e.target.value)}
                  className="w-full rounded-xl bg-[#070B14] border border-slate-800 px-3.5 py-2.5 text-sm text-white"
                />
                <input
                  type="text"
                  placeholder="Short description"
                  value={subjDesc}
                  onChange={(e) => setSubjDesc(e.target.value)}
                  className="w-full rounded-xl bg-[#070B14] border border-slate-800 px-3.5 py-2.5 text-sm text-white"
                />
                <div className="flex gap-2">
                  <button
                    type="submit"
                    className="rounded-xl bg-gradient-to-r from-blue-600 to-cyan-500 px-4 py-2 text-xs font-semibold text-white cursor-pointer"
                  >
                    {editingSubjId ? 'Update Subject' : 'Create Subject'}
                  </button>
                  {editingSubjId && (
                    <button
                      type="button"
                      onClick={() => {
                        setEditingSubjId(null);
                        setSubjName('');
                        setSubjDesc('');
                      }}
                      className="rounded-xl bg-slate-800 px-4 py-2 text-xs text-slate-300 cursor-pointer"
                    >
                      Cancel
                    </button>
                  )}
                </div>
              </form>

              <div className="lg:col-span-7 rounded-2xl bg-[#0B1221]/85 backdrop-blur-xl border border-cyan-500/20 p-4 sm:p-5 space-y-3">
                <h2 className="font-display text-lg font-bold text-white">
                  Active Subjects ({subjects.length})
                </h2>
                <div className="space-y-2 max-h-56 overflow-y-auto">
                  {subjects.map((s) => (
                    <div
                      key={s.id}
                      className="flex items-center justify-between rounded-xl bg-[#070B14] border border-slate-800 p-3"
                    >
                      <div>
                        <div className="text-sm font-semibold text-white">{s.name}</div>
                        <div className="text-xs text-slate-400">{s.description}</div>
                      </div>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            setEditingSubjId(s.id);
                            setSubjName(s.name);
                            setSubjDesc(s.description);
                          }}
                          className="p-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-cyan-300 cursor-pointer"
                          title="Edit subject"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleDeleteSubject(s.id)}
                          className="p-2 rounded-lg bg-slate-800 hover:bg-rose-600/30 text-rose-400 cursor-pointer"
                          title="Delete subject"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            {/* Question Builder */}
            <form
              onSubmit={handleSaveQuestion}
              className="rounded-2xl bg-[#0B1221]/85 backdrop-blur-xl border border-cyan-500/20 p-6 space-y-4"
            >
              <h2 className="font-display text-lg font-bold text-white flex items-center gap-2">
                <Plus className="w-4 h-4 text-cyan-400" />
                {editingQId ? 'Edit Question' : 'Add Quiz Question'}
              </h2>

              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2.5 sm:gap-3">
                <select
                  value={qSubjId}
                  onChange={(e) => setQSubjId(e.target.value)}
                  className="rounded-xl bg-[#070B14] border border-slate-800 px-3 py-2 text-sm text-white"
                >
                  {subjects.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
                <select
                  value={qDiff}
                  onChange={(e) => setQDiff(e.target.value as Difficulty)}
                  className="rounded-xl bg-[#070B14] border border-slate-800 px-3 py-2 text-sm text-white"
                >
                  <option value="easy">Easy</option>
                  <option value="medium">Medium</option>
                  <option value="hard">Hard</option>
                </select>
                <input
                  type="number"
                  min={5}
                  max={120}
                  value={qTime}
                  onChange={(e) => setQTime(Number(e.target.value))}
                  placeholder="Time (sec)"
                  className="rounded-xl bg-[#070B14] border border-slate-800 px-3 py-2 text-sm text-white"
                />
                <input
                  type="number"
                  min={5}
                  max={100}
                  value={qXp}
                  onChange={(e) => setQXp(Number(e.target.value))}
                  placeholder="XP Value"
                  className="rounded-xl bg-[#070B14] border border-slate-800 px-3 py-2 text-sm text-white"
                />
                <select
                  value={qEventId}
                  onChange={(e) => setQEventId(e.target.value)}
                  className="rounded-xl bg-[#070B14] border border-slate-800 px-3 py-2 text-xs text-white"
                >
                  <option value="">General Pool (No Event)</option>
                  {events.map((ev) => (
                    <option key={ev.id} value={ev.id}>
                      Event: {ev.title}
                    </option>
                  ))}
                </select>
              </div>

              <textarea
                rows={2}
                required
                placeholder="Question prompt..."
                value={qText}
                onChange={(e) => setQText(e.target.value)}
                className="w-full rounded-xl bg-[#070B14] border border-slate-800 px-4 py-2.5 text-sm text-white"
              />

              {/* ImgBB Question Diagram Upload */}
              <div className="flex items-center gap-3">
                <input
                  type="text"
                  placeholder="Optional Diagram URL (or upload compressed diagram to ImgBB ->)"
                  value={qImageUrl}
                  onChange={(e) => setQImageUrl(e.target.value)}
                  className="flex-1 rounded-xl bg-[#070B14] border border-slate-800 px-3.5 py-2 text-xs text-white"
                />
                <label className="inline-flex items-center gap-2 rounded-xl bg-slate-800 hover:bg-slate-700 px-4 py-2 text-xs font-semibold text-cyan-300 cursor-pointer">
                  <Upload className="w-3.5 h-3.5" />
                  <span>{uploadingImage ? 'Uploading...' : 'Upload to ImgBB'}</span>
                  <input
                    type="file"
                    accept="image/png,image/jpeg,image/webp,image/gif"
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) void handleImgBBUpload(f, setQImageUrl);
                    }}
                  />
                </label>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 sm:gap-3">
                {qOptions.map((opt, idx) => (
                  <div key={idx} className="flex items-center gap-2">
                    <input
                      type="radio"
                      name="correctOpt"
                      checked={qCorrect === idx}
                      onChange={() => setQCorrect(idx)}
                      title="Mark as correct option"
                      className="w-4 h-4 accent-emerald-500"
                    />
                    <input
                      type="text"
                      required
                      placeholder={`Option ${String.fromCharCode(65 + idx)}`}
                      value={opt}
                      onChange={(e) => {
                        const next = [...qOptions] as [string, string, string, string];
                        next[idx] = e.target.value;
                        setQOptions(next);
                      }}
                      className="flex-1 rounded-xl bg-[#070B14] border border-slate-800 px-3 py-2 text-sm text-white"
                    />
                  </div>
                ))}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 sm:gap-3">
                <input
                  type="text"
                  placeholder="Explanation shown after answer"
                  value={qExplanation}
                  onChange={(e) => setQExplanation(e.target.value)}
                  className="sm:col-span-2 rounded-xl bg-[#070B14] border border-slate-800 px-3.5 py-2 text-sm text-white"
                />
                <select
                  value={qStatus}
                  onChange={(e) => setQStatus(e.target.value as 'published' | 'draft')}
                  className="rounded-xl bg-[#070B14] border border-slate-800 px-3 py-2 text-sm text-white"
                >
                  <option value="published">Published</option>
                  <option value="draft">Draft</option>
                </select>
              </div>

              <div className="flex gap-2">
                <button
                  type="submit"
                  className="rounded-xl bg-gradient-to-r from-blue-600 to-cyan-500 px-5 py-2.5 text-xs font-semibold text-white cursor-pointer"
                >
                  {editingQId ? 'Update Question' : 'Save Question'}
                </button>
                {editingQId && (
                  <button
                    type="button"
                    onClick={() => {
                      setEditingQId(null);
                      setQText('');
                      setQOptions(['', '', '', '']);
                    }}
                    className="rounded-xl bg-slate-800 px-4 py-2 text-xs text-slate-300 cursor-pointer"
                  >
                    Cancel Edit
                  </button>
                )}
              </div>
            </form>

            {/* Question Search & Bank */}
            <div className="rounded-2xl bg-[#0B1221]/85 backdrop-blur-xl border border-cyan-500/20 p-6 space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 sm:gap-3">
                <h2 className="font-display text-lg font-bold text-white">
                  Question Bank ({filteredQuestions.length})
                </h2>
                <div className="flex flex-wrap items-center gap-2">
                  <div className="relative">
                    <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-3" />
                    <input
                      type="text"
                      placeholder="Search questions..."
                      value={qSearch}
                      onChange={(e) => setQSearch(e.target.value)}
                      className="rounded-xl bg-[#070B14] border border-slate-800 pl-8 pr-3 py-2 text-xs text-white"
                    />
                  </div>
                  <select
                    value={qFilterSubj}
                    onChange={(e) => setQFilterSubj(e.target.value)}
                    className="rounded-xl bg-[#070B14] border border-slate-800 px-3 py-2 text-xs text-white"
                  >
                    <option value="all">All Subjects</option>
                    {subjects.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))}
                  </select>
                  <select
                    value={qFilterDiff}
                    onChange={(e) => setQFilterDiff(e.target.value)}
                    className="rounded-xl bg-[#070B14] border border-slate-800 px-3 py-2 text-xs text-white"
                  >
                    <option value="all">All Difficulties</option>
                    <option value="easy">Easy</option>
                    <option value="medium">Medium</option>
                    <option value="hard">Hard</option>
                  </select>
                </div>
              </div>

              <div className="space-y-2 max-h-96 overflow-y-auto">
                {filteredQuestions.map((q) => (
                  <div
                    key={q.id}
                    className="flex items-center justify-between gap-4 rounded-xl bg-[#070B14] border border-slate-800 p-3.5"
                  >
                    <div className="min-w-0">
                      <div className="text-xs text-slate-400">
                        {q.subjectName} · {q.difficulty} · {q.status} · {q.xpValue} XP
                      </div>
                      <div className="text-sm font-medium text-white truncate">
                        {q.questionText}
                      </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => {
                          setEditingQId(q.id);
                          setQSubjId(q.subjectId);
                          setQDiff(q.difficulty);
                          setQText(q.questionText);
                          setQImageUrl(q.imageUrl);
                          setQOptions(q.options);
                          setQCorrect(q.correctIndex);
                          setQExplanation(q.explanation);
                          setQTime(q.timeLimitSec);
                          setQXp(q.xpValue);
                          setQStatus(q.status);
                          setQEventId(q.eventId);
                        }}
                        className="p-2 rounded-lg bg-slate-800 text-cyan-300 cursor-pointer"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDeleteQuestion(q.id)}
                        className="p-2 rounded-lg bg-slate-800 text-rose-400 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* 3. EVENT MANAGEMENT */}
        {tab === 'events' && (
          <div className="space-y-6">
            <form
              onSubmit={handleSaveEvent}
              className="rounded-2xl bg-[#0B1221]/85 backdrop-blur-xl border border-cyan-500/20 p-6 space-y-4"
            >
              <h2 className="font-display text-lg font-bold text-white">
                {editingEventId ? 'Edit Event' : 'Create Scheduled Event'}
              </h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <input
                  type="text"
                  required
                  placeholder="Event Title"
                  value={evtTitle}
                  onChange={(e) => setEvtTitle(e.target.value)}
                  className="rounded-xl bg-[#070B14] border border-slate-800 px-3.5 py-2.5 text-sm text-white"
                />
                <input
                  type="text"
                  placeholder="Reward Summary"
                  value={evtReward}
                  onChange={(e) => setEvtReward(e.target.value)}
                  className="rounded-xl bg-[#070B14] border border-slate-800 px-3.5 py-2.5 text-sm text-white"
                />
              </div>
              <textarea
                rows={2}
                placeholder="Event description"
                value={evtDesc}
                onChange={(e) => setEvtDesc(e.target.value)}
                className="w-full rounded-xl bg-[#070B14] border border-slate-800 px-3.5 py-2.5 text-sm text-white"
              />
              <div className="flex items-center gap-3">
                <input
                  type="text"
                  placeholder="Event Banner URL (or upload via ImgBB)"
                  value={evtBanner}
                  onChange={(e) => setEvtBanner(e.target.value)}
                  className="flex-1 rounded-xl bg-[#070B14] border border-slate-800 px-3.5 py-2 text-xs text-white"
                />
                <label className="inline-flex items-center gap-2 rounded-xl bg-slate-800 px-4 py-2 text-xs font-semibold text-cyan-300 cursor-pointer">
                  <Upload className="w-3.5 h-3.5" />
                  <span>{uploadingImage ? 'Uploading...' : 'Upload Banner'}</span>
                  <input
                    type="file"
                    accept="image/png,image/jpeg,image/webp,image/gif"
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) void handleImgBBUpload(f, setEvtBanner);
                    }}
                  />
                </label>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs text-slate-400 mb-1">Start Date/Time</label>
                  <input
                    type="datetime-local"
                    value={evtStart}
                    onChange={(e) => setEvtStart(e.target.value)}
                    className="w-full rounded-xl bg-[#070B14] border border-slate-800 px-3 py-2 text-xs text-white"
                  />
                </div>
                <div>
                  <label className="block text-xs text-slate-400 mb-1">End Date/Time</label>
                  <input
                    type="datetime-local"
                    value={evtEnd}
                    onChange={(e) => setEvtEnd(e.target.value)}
                    className="w-full rounded-xl bg-[#070B14] border border-slate-800 px-3 py-2 text-xs text-white"
                  />
                </div>
                <div>
                  <label className="block text-xs text-slate-400 mb-1">Time/Question (s)</label>
                  <input
                    type="number"
                    min={5}
                    max={90}
                    value={evtTimePerQ}
                    onChange={(e) => setEvtTimePerQ(Number(e.target.value))}
                    className="w-full rounded-xl bg-[#070B14] border border-slate-800 px-3 py-2 text-xs text-white"
                  />
                </div>
              </div>
              <div className="flex items-center justify-between">
                <label className="flex items-center gap-2 text-xs text-slate-300">
                  <input
                    type="checkbox"
                    checked={evtPublished}
                    onChange={(e) => setEvtPublished(e.target.checked)}
                    className="w-4 h-4 accent-cyan-500"
                  />
                  Publish Event Immediately
                </label>
                <button
                  type="submit"
                  className="rounded-xl bg-gradient-to-r from-blue-600 to-cyan-500 px-5 py-2 text-xs font-semibold text-white cursor-pointer"
                >
                  {editingEventId ? 'Update Event' : 'Create Event'}
                </button>
              </div>
            </form>

            <div className="rounded-2xl bg-[#0B1221]/85 backdrop-blur-xl border border-cyan-500/20 p-6 space-y-3">
              <h2 className="font-display text-lg font-bold text-white">
                Scheduled &amp; Published Events ({events.length})
              </h2>
              <div className="space-y-2.5">
                {events.map((evt) => (
                  <div
                    key={evt.id}
                    className="flex items-center justify-between rounded-xl bg-[#070B14] border border-slate-800 p-4"
                  >
                    <div>
                      <div className="text-sm font-semibold text-white">{evt.title}</div>
                      <div className="text-xs text-slate-400">
                        {evt.isPublished ? 'Published' : 'Unpublished'} ·{' '}
                        {evt.startAt?.toDate().toLocaleString()} → {evt.endAt?.toDate().toLocaleString()}
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => void handleViewEventParticipants(evt)}
                        className="rounded-lg bg-slate-800 px-3 py-1.5 text-xs text-cyan-300 cursor-pointer"
                      >
                        Results
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setEditingEventId(evt.id);
                          setEvtTitle(evt.title);
                          setEvtDesc(evt.description);
                          setEvtBanner(evt.bannerUrl);
                          setEvtRules(evt.rulesText);
                          setEvtReward(evt.rewardText);
                          setEvtTimePerQ(evt.timePerQuestion);
                          setEvtPublished(evt.isPublished);
                        }}
                        className="p-2 rounded-lg bg-slate-800 text-slate-200 cursor-pointer"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          await deleteDoc(doc(db, 'events', evt.id));
                          await writeAuditLog('DELETE_EVENT', evt.id, evt.title);
                        }}
                        className="p-2 rounded-lg bg-slate-800 text-rose-400 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>

              {selectedEventRoster && (
                <div className="mt-4 rounded-xl bg-[#070B14] border border-cyan-500/30 p-4 space-y-2">
                  <div className="flex justify-between text-xs font-semibold text-white">
                    <span>Participants: {selectedEventRoster.title}</span>
                    <button
                      type="button"
                      onClick={() => setSelectedEventRoster(null)}
                      className="text-slate-400 cursor-pointer"
                    >
                      Close
                    </button>
                  </div>
                  {selectedEventRoster.participants.length === 0 ? (
                    <p className="text-xs text-slate-400">No entries yet.</p>
                  ) : (
                    selectedEventRoster.participants.map((p, idx) => (
                      <div key={p.id} className="flex justify-between text-xs text-slate-300">
                        <span>
                          #{idx + 1} {p.displayName} ({p.playerId})
                        </span>
                        <span className="font-mono-num">
                          {p.score}/{p.totalQuestions} · {p.timeSpentSec}s
                        </span>
                      </div>
                    ))
                  )}
                </div>
              )}
            </div>
          </div>
        )}

        {/* 4. RANKED SEASONS, RESET RANKS & LIVE MATCH MONITORING */}
        {tab === 'ranked' && (() => {
          const lockedCount = players.filter(
            (p) => getWeeklyRankedQuota(p, serverNowMs).isLocked
          ).length;
          return (
          <div className="space-y-4 md:space-y-6">
            {resetRanksCard}

            {/* Weekly Ranked Match Limit Override */}
            <div className="rounded-2xl bg-[#0B1221]/85 backdrop-blur-xl border border-amber-400/30 p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-3.5">
              <div className="space-y-1 min-w-0">
                <div className="flex items-center gap-2 text-amber-300 font-display text-base sm:text-lg font-bold">
                  <Clock className="w-4 h-4 sm:w-5 sm:h-5 text-amber-400 shrink-0" />
                  <span>Weekly Ranked Match Limit (3/Week)</span>
                </div>
                <p className="text-xs text-slate-300/90 leading-relaxed">
                  Manually unlock Ranked Mode and restore all {players.length} players to <strong className="text-white">3/3 matches</strong>.{' '}
                  <span className="font-mono-num text-amber-300">
                    {lockedCount} currently locked
                  </span>
                  .
                </p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                {confirmResetAllQuotas ? (
                  <>
                    <button
                      type="button"
                      disabled={resettingAllQuotas}
                      onClick={() => void handleResetAllQuotas()}
                      className="min-h-[42px] inline-flex items-center justify-center gap-2 rounded-xl bg-amber-500 hover:bg-amber-400 px-4 py-2 text-xs font-bold text-slate-950 cursor-pointer disabled:opacity-60"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      <span>{resettingAllQuotas ? 'Resetting...' : 'Confirm Reset All (3/3)'}</span>
                    </button>
                    <button
                      type="button"
                      disabled={resettingAllQuotas}
                      onClick={() => setConfirmResetAllQuotas(false)}
                      className="min-h-[42px] rounded-xl bg-slate-800 hover:bg-slate-700 px-3 py-2 text-xs font-semibold text-slate-200 cursor-pointer"
                    >
                      Cancel
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      arenaAudio.playClick();
                      setConfirmResetAllQuotas(true);
                    }}
                    className="min-h-[42px] inline-flex items-center justify-center gap-2 rounded-xl bg-amber-500/18 hover:bg-amber-500/28 border border-amber-400/45 px-4 py-2 text-xs font-bold text-amber-200 cursor-pointer transition-colors"
                  >
                    <RotateCcw className="w-3.5 h-3.5 text-amber-400" />
                    <span>Reset All Limits (3/3)</span>
                  </button>
                )}
              </div>
            </div>

            <form
              onSubmit={handleCreateSeason}
              className="rounded-2xl bg-[#0B1221]/85 backdrop-blur-xl border border-cyan-500/20 p-4 sm:p-6 space-y-4"
            >
              <h2 className="font-display text-lg font-bold text-white flex items-center gap-2">
                <Crown className="w-5 h-5 text-amber-400" />
                Rank Mode Season Configuration
              </h2>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <input
                  type="text"
                  required
                  placeholder="Season Title"
                  value={seasonTitle}
                  onChange={(e) => setSeasonTitle(e.target.value)}
                  className="rounded-xl bg-[#070B14] border border-slate-800 px-3.5 py-2.5 text-sm text-white"
                />
                <input
                  type="text"
                  required
                  placeholder="Season Key (e.g. S2-2026)"
                  value={seasonKey}
                  onChange={(e) => setSeasonKey(e.target.value)}
                  className="rounded-xl bg-[#070B14] border border-slate-800 px-3.5 py-2.5 text-sm text-white font-mono-num"
                />
                <label className="flex items-center gap-2 rounded-xl bg-[#070B14] border border-slate-800 px-3.5 py-2.5 text-xs text-slate-200 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={seasonActive}
                    onChange={(e) => setSeasonActive(e.target.checked)}
                    className="w-4 h-4 accent-cyan-500"
                  />
                  <span>Active Season</span>
                </label>
              </div>
              <input
                type="text"
                placeholder="Season reward summary..."
                value={seasonReward}
                onChange={(e) => setSeasonReward(e.target.value)}
                className="w-full rounded-xl bg-[#070B14] border border-slate-800 px-3.5 py-2.5 text-sm text-white"
              />
              <button
                type="submit"
                className="rounded-xl bg-gradient-to-r from-blue-600 to-cyan-500 px-5 py-2.5 text-xs font-semibold text-white cursor-pointer"
              >
                Create Ranked Season
              </button>

              <div className="space-y-2 pt-2">
                {seasons.map((s) => (
                  <div
                    key={s.id}
                    className="flex items-center justify-between rounded-xl bg-[#070B14] border border-slate-800 px-4 py-3 text-xs"
                  >
                    <div>
                      <div className="font-semibold text-white">
                        {s.title} <span className="text-cyan-400 font-mono-num">({s.seasonKey})</span>
                      </div>
                      <div className="text-slate-400">{s.rewardSummary}</div>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() =>
                          void updateDoc(doc(db, 'rankedSeasons', s.id), {
                            isActive: !s.isActive,
                          })
                        }
                        className={`rounded-lg px-3 py-1.5 font-semibold cursor-pointer ${
                          s.isActive
                            ? 'bg-emerald-500/20 text-emerald-300'
                            : 'bg-slate-800 text-slate-400'
                        }`}
                      >
                        {s.isActive ? 'Active' : 'Inactive'}
                      </button>
                      <button
                        type="button"
                        onClick={() => void deleteDoc(doc(db, 'rankedSeasons', s.id))}
                        className="p-2 rounded-lg bg-slate-800 text-rose-400 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </form>

            {/* Live Match Monitoring */}
            <div className="rounded-2xl bg-[#0B1221]/85 backdrop-blur-xl border border-cyan-500/20 p-6 space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="font-display text-lg font-bold text-white flex items-center gap-2">
                  <Activity className="w-5 h-5 text-cyan-400" />
                  Live Multiplayer Match Monitor ({liveRooms.length})
                </h2>
                <span className="text-xs text-emerald-400">Real-Time Cloud Stream</span>
              </div>

              {liveRooms.length === 0 ? (
                <p className="text-xs text-slate-400">No active or recent Custom Rooms found.</p>
              ) : (
                <div className="space-y-2 max-h-96 overflow-y-auto">
                  {liveRooms.map((r) => {
                    const activeCount = Math.max(
                      r.playerUids?.length || 0,
                      Object.keys(r.players || {}).length,
                      r.playerCount || 0
                    );
                    return (
                      <div
                        key={r.id}
                        className="flex items-center justify-between rounded-xl bg-[#070B14] border border-slate-800 px-4 py-3 text-xs"
                      >
                        <div>
                          <div className="font-semibold text-white">
                            Room <span className="font-mono-num text-cyan-300">{r.roomCode}</span> · Host: {r.hostName}
                          </div>
                          <div className="text-slate-400">
                            {r.subjectName} · {activeCount}/{r.maxPlayers} players · Status: <span className="uppercase text-amber-300">{r.status}</span>
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={async () => {
                            await deleteDoc(doc(db, 'rooms', r.id));
                            await writeAuditLog('CLOSE_CUSTOM_ROOM', r.id, `Closed room ${r.roomCode}`);
                          }}
                          className="rounded-lg bg-rose-500/15 hover:bg-rose-500/25 text-rose-300 px-3 py-1.5 font-semibold cursor-pointer"
                        >
                          Force Close
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
          );
        })()}

        {/* 5. NOTIFICATIONS */}
        {tab === 'notifications' && (
          <div className="space-y-6">
            <form
              onSubmit={handleCreateNotification}
              className="rounded-2xl bg-[#0B1221]/85 backdrop-blur-xl border border-cyan-500/20 p-6 space-y-4"
            >
              <h2 className="font-display text-lg font-bold text-white">
                Publish Live Announcement / Notification
              </h2>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <input
                  type="text"
                  required
                  placeholder="Title"
                  value={notifTitle}
                  onChange={(e) => setNotifTitle(e.target.value)}
                  className="rounded-xl bg-[#070B14] border border-slate-800 px-3.5 py-2 text-sm text-white"
                />
                <select
                  value={notifCategory}
                  onChange={(e) =>
                    setNotifCategory(e.target.value as 'announcement' | 'event' | 'update' | 'reward')
                  }
                  className="rounded-xl bg-[#070B14] border border-slate-800 px-3 py-2 text-sm text-white"
                >
                  <option value="announcement">Announcement</option>
                  <option value="event">Event</option>
                  <option value="update">Update</option>
                  <option value="reward">Reward</option>
                </select>
                <select
                  value={notifAudience}
                  onChange={(e) =>
                    setNotifAudience(e.target.value as 'all' | 'ranked' | 'new_players')
                  }
                  className="rounded-xl bg-[#070B14] border border-slate-800 px-3 py-2 text-sm text-white"
                >
                  <option value="all">All Players</option>
                  <option value="ranked">Ranked Players</option>
                  <option value="new_players">New Players</option>
                </select>
              </div>
              <textarea
                rows={2}
                required
                placeholder="Notification message..."
                value={notifMsg}
                onChange={(e) => setNotifMsg(e.target.value)}
                className="w-full rounded-xl bg-[#070B14] border border-slate-800 px-3.5 py-2 text-sm text-white"
              />
              <div className="flex flex-col sm:flex-row sm:items-center gap-2.5 sm:gap-3">
                <input
                  type="text"
                  placeholder="Optional Image URL"
                  value={notifImage}
                  onChange={(e) => setNotifImage(e.target.value)}
                  className="flex-1 rounded-xl bg-[#070B14] border border-slate-800 px-3.5 py-2 text-xs text-white"
                />
                <label className="inline-flex items-center gap-2 rounded-xl bg-slate-800 px-4 py-2 text-xs font-semibold text-cyan-300 cursor-pointer">
                  <Upload className="w-3.5 h-3.5" />
                  <span>{uploadingImage ? 'Uploading...' : 'Upload Image'}</span>
                  <input
                    type="file"
                    accept="image/png,image/jpeg,image/webp,image/gif"
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) void handleImgBBUpload(f, setNotifImage);
                    }}
                  />
                </label>
                <input
                  type="datetime-local"
                  value={notifExpires}
                  onChange={(e) => setNotifExpires(e.target.value)}
                  className="rounded-xl bg-[#070B14] border border-slate-800 px-3 py-2 text-xs text-white"
                />
              </div>
              <button
                type="submit"
                className="rounded-xl bg-gradient-to-r from-blue-600 to-cyan-500 px-5 py-2.5 text-xs font-semibold text-white cursor-pointer"
              >
                Send Live Notification
              </button>
            </form>

            <div className="rounded-2xl bg-[#0B1221]/85 backdrop-blur-xl border border-cyan-500/20 p-6 space-y-2.5">
              <h2 className="font-display text-lg font-bold text-white">Published Feed</h2>
              {notifications.map((n) => (
                <div
                  key={n.id}
                  className="flex items-center justify-between rounded-xl bg-[#070B14] border border-slate-800 p-3.5"
                >
                  <div>
                    <div className="text-sm font-semibold text-white">{n.title}</div>
                    <div className="text-xs text-slate-400">
                      {n.category} · {n.targetAudience} · {n.message}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={async () => {
                      await deleteDoc(doc(db, 'notifications', n.id));
                      await writeAuditLog('DELETE_NOTIFICATION', n.id, n.title);
                    }}
                    className="p-2 rounded-lg bg-slate-800 text-rose-400 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* 6. APPLICATION VERSION MANAGEMENT */}
        {tab === 'version' && (
          <form
            onSubmit={handleSaveGlobalSettings}
            className="rounded-2xl bg-[#0B1221]/85 backdrop-blur-xl border border-cyan-500/20 p-6 space-y-4"
          >
            <h2 className="font-display text-xl font-bold text-white">
              Application Version Management
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs text-slate-400 mb-1">Current Version</label>
                <input
                  type="text"
                  value={curVer}
                  onChange={(e) => setCurVer(e.target.value)}
                  className="w-full rounded-xl bg-[#070B14] border border-slate-800 px-3.5 py-2.5 font-mono-num text-sm text-white"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-400 mb-1">Latest Version</label>
                <input
                  type="text"
                  value={latVer}
                  onChange={(e) => setLatVer(e.target.value)}
                  className="w-full rounded-xl bg-[#070B14] border border-slate-800 px-3.5 py-2.5 font-mono-num text-sm text-white"
                />
              </div>
            </div>
            <div>
              <label className="block text-xs text-slate-400 mb-1">Update Announcement</label>
              <input
                type="text"
                value={updAnnouncement}
                onChange={(e) => setUpdAnnouncement(e.target.value)}
                className="w-full rounded-xl bg-[#070B14] border border-slate-800 px-3.5 py-2.5 text-sm text-white"
              />
            </div>
            <div>
              <label className="block text-xs text-slate-400 mb-1">Release Notes</label>
              <textarea
                rows={3}
                value={relNotes}
                onChange={(e) => setRelNotes(e.target.value)}
                className="w-full rounded-xl bg-[#070B14] border border-slate-800 px-3.5 py-2.5 text-sm text-white"
              />
            </div>
            <button
              type="submit"
              className="rounded-xl bg-gradient-to-r from-blue-600 to-cyan-500 px-6 py-2.5 text-sm font-semibold text-white cursor-pointer"
            >
              Publish Version Update
            </button>
          </form>
        )}

        {/* 7. PLAYER MANAGEMENT */}
        {tab === 'players' && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 md:gap-6">
            <div className="lg:col-span-7 rounded-2xl bg-[#0B1221]/85 backdrop-blur-xl border border-cyan-500/20 p-4 sm:p-5 space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 sm:gap-3">
                <h2 className="font-display text-lg font-bold text-white">
                  Registered Players ({filteredPlayers.length})
                </h2>
                <input
                  type="text"
                  placeholder="Search name or Player ID..."
                  value={playerSearch}
                  onChange={(e) => setPlayerSearch(e.target.value)}
                  className="w-full sm:w-auto rounded-xl bg-[#070B14] border border-slate-800 px-3.5 py-2 text-xs text-white min-h-[40px]"
                />
              </div>
              <div className="space-y-2 max-h-[500px] overflow-y-auto">
                {filteredPlayers.map((p) => {
                  const pQuota = getWeeklyRankedQuota(p, serverNowMs);
                  const isResettingThis = resettingQuotaUid === p.uid;
                  return (
                  <div
                    key={p.uid}
                    className="flex items-center justify-between gap-3 rounded-xl bg-[#070B14] border border-slate-800 p-3"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <img
                        src={p.avatarUrl}
                        alt={p.displayName}
                        referrerPolicy="no-referrer"
                        className="w-9 h-9 rounded-lg object-cover shrink-0"
                      />
                      <div className="min-w-0">
                        <div className="text-sm font-semibold text-white truncate flex items-center gap-2">
                          <span className="truncate">{p.displayName}</span>
                          {p.isSuspended ? (
                            <span className="text-rose-400 text-xs shrink-0">(Suspended)</span>
                          ) : null}
                          <span
                            className={`font-mono-num text-[10px] font-bold px-1.5 py-0.5 rounded-md border shrink-0 ${
                              pQuota.isLocked
                                ? 'bg-rose-500/15 border-rose-500/35 text-rose-300'
                                : pQuota.remaining < pQuota.limit
                                  ? 'bg-amber-500/15 border-amber-500/35 text-amber-300'
                                  : 'bg-emerald-500/10 border-emerald-500/25 text-emerald-300'
                            }`}
                          >
                            {pQuota.remaining}/{pQuota.limit} Ranked
                          </span>
                        </div>
                        <div className="text-xs text-slate-400 font-mono-num">
                          ID {p.playerId} · Lv.{p.level} · {p.xp} XP · {p.rankPoints} RP
                        </div>
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        disabled={isResettingThis || pQuota.used === 0}
                        onClick={() => void handleResetUserQuota(p)}
                        title="Reset weekly ranked match limit to 3/3"
                        className="rounded-lg bg-amber-500/15 hover:bg-amber-500/25 border border-amber-400/30 px-2.5 py-1.5 text-xs font-semibold text-amber-200 cursor-pointer disabled:opacity-40 disabled:cursor-default"
                      >
                        {isResettingThis ? 'Resetting...' : 'Reset Quota'}
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleInspectPlayer(p)}
                        className="rounded-lg bg-slate-800 hover:bg-slate-700 px-3 py-1.5 text-xs text-cyan-300 cursor-pointer"
                      >
                        Inspect
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleToggleSuspend(p)}
                        className={`rounded-lg px-3 py-1.5 text-xs font-semibold cursor-pointer ${
                          p.isSuspended
                            ? 'bg-emerald-500/20 text-emerald-300'
                            : 'bg-rose-500/20 text-rose-300'
                        }`}
                      >
                        {p.isSuspended ? 'Restore' : 'Suspend'}
                      </button>
                    </div>
                  </div>
                  );
                })}
              </div>
            </div>

            <div className="lg:col-span-5 rounded-2xl bg-[#0B1221]/85 backdrop-blur-xl border border-cyan-500/20 p-4 sm:p-5 space-y-4 h-fit">
              <h2 className="font-display text-lg font-bold text-white">Player Profile Details</h2>
              {!inspectedPlayer ? (
                <p className="text-xs text-slate-400">
                  Select any player to view private details, school info, and recent match history.
                </p>
              ) : (
                <div className="space-y-3 text-xs">
                  <div className="flex items-center gap-3">
                    <img
                      src={inspectedPlayer.pub.avatarUrl}
                      alt={inspectedPlayer.pub.displayName}
                      referrerPolicy="no-referrer"
                      className="w-12 h-12 rounded-xl object-cover"
                    />
                    <div>
                      <div className="text-sm font-bold text-white">
                        {inspectedPlayer.pub.displayName}
                      </div>
                      <div className="font-mono-num text-cyan-300">
                        ID {inspectedPlayer.pub.playerId}
                      </div>
                    </div>
                  </div>
                  {inspectedPlayer.priv && (
                    <div className="rounded-xl bg-[#070B14] border border-slate-800 p-3 space-y-1 text-slate-300">
                      <div>Email: {inspectedPlayer.priv.email}</div>
                      <div>Full Name: {inspectedPlayer.priv.fullName}</div>
                      <div>School: {inspectedPlayer.priv.schoolName}</div>
                      <div>Birthday: {inspectedPlayer.priv.birthday}</div>
                    </div>
                  )}
                  <div className="rounded-xl bg-[#070B14] border border-slate-800 p-3 space-y-2 font-mono-num text-slate-300">
                    <div>Level {inspectedPlayer.pub.level} · {inspectedPlayer.pub.xp} XP</div>
                    <div>Games: {inspectedPlayer.pub.gamesPlayed} · Wins: {inspectedPlayer.pub.gamesWon}</div>
                    <div>Accuracy: {inspectedPlayer.pub.accuracy}%</div>
                    {(() => {
                      const iq = getWeeklyRankedQuota(inspectedPlayer.pub, serverNowMs);
                      return (
                        <div className="flex items-center justify-between pt-2 border-t border-slate-800">
                          <span className={iq.isLocked ? 'text-rose-300' : 'text-amber-300'}>
                            Weekly Ranked: {iq.remaining}/{iq.limit} left
                          </span>
                          <button
                            type="button"
                            disabled={resettingQuotaUid === inspectedPlayer.pub.uid || iq.used === 0}
                            onClick={() => void handleResetUserQuota(inspectedPlayer.pub)}
                            className="font-sans rounded-lg bg-amber-500/18 hover:bg-amber-500/28 border border-amber-400/35 px-2.5 py-1 text-[11px] font-semibold text-amber-200 cursor-pointer disabled:opacity-40 disabled:cursor-default"
                          >
                            {resettingQuotaUid === inspectedPlayer.pub.uid ? 'Resetting...' : 'Reset to 3/3'}
                          </button>
                        </div>
                      );
                    })()}
                  </div>
                  <div>
                    <div className="font-semibold text-white mb-1.5">Recent Matches</div>
                    {inspectedPlayer.matches.length === 0 ? (
                      <div className="text-slate-400">No matches recorded.</div>
                    ) : (
                      <div className="space-y-1.5">
                        {inspectedPlayer.matches.map((m) => (
                          <div
                            key={m.id}
                            className="flex justify-between rounded-lg bg-[#070B14] px-3 py-2 text-slate-300"
                          >
                            <span>{m.subjectName}</span>
                            <span className="font-mono-num">
                              {m.score}/{m.totalQuestions} (+{m.xpEarned} XP)
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>
          </div>
        )}

        {/* 8. AUDIT LOGS */}
        {tab === 'logs' && (
          <div className="rounded-2xl bg-[#0B1221]/85 backdrop-blur-xl border border-cyan-500/20 p-4 sm:p-6 space-y-3">
            <h2 className="font-display text-lg font-bold text-white">
              Administrative Audit Log ({logs.length})
            </h2>
            <div className="space-y-2 max-h-[540px] overflow-y-auto no-scrollbar">
              {logs.map((l) => (
                <div
                  key={l.id}
                  className="flex flex-col sm:flex-row sm:items-center justify-between gap-1 sm:gap-3 rounded-xl bg-[#070B14] border border-slate-800 px-3.5 py-2.5 sm:px-4 sm:py-3 text-xs"
                >
                  <div className="min-w-0 break-words">
                    <span className="font-mono-num font-bold text-cyan-300">{l.action}</span>
                    <span className="text-slate-400 mx-1.5">·</span>
                    <span className="text-slate-200">{l.details}</span>
                  </div>
                  <div className="text-[11px] text-slate-400 font-mono-num shrink-0">
                    {l.adminEmail} · {l.createdAt?.toDate().toLocaleString() || 'Just now'}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </main>

      <ResetRanksSheet
        open={resetSheetOpen}
        playerCount={players.length}
        resetting={resettingRanks}
        defaultScope={resetSheetScope}
        onClose={() => setResetSheetOpen(false)}
        onConfirm={handleConfirmResetRanks}
      />

      {/* Subtle Success Toast Notification */}
      <AnimatePresence>
        {toastMsg && (
          <motion.div
            initial={{ opacity: 0, y: 20, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 16, scale: 0.96 }}
            role="status"
            aria-live="polite"
            className="fixed bottom-5 left-1/2 -translate-x-1/2 z-50 w-[calc(100%-24px)] max-w-md rounded-2xl bg-[#0B1221]/95 backdrop-blur-2xl border border-emerald-400/45 shadow-[0_12px_40px_rgba(2,6,23,0.8)] px-4 py-3 flex items-center justify-between gap-3 pb-safe"
          >
            <div className="flex items-center gap-2.5 min-w-0 text-xs font-medium text-emerald-200">
              <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
              <span className="truncate">{toastMsg}</span>
            </div>
            {onViewLeaderboard && (
              <button
                type="button"
                onClick={() => {
                  arenaAudio.playClick();
                  setToastMsg(null);
                  onViewLeaderboard();
                }}
                className="shrink-0 inline-flex items-center gap-1 rounded-xl bg-emerald-500/18 hover:bg-emerald-500/28 border border-emerald-400/40 px-2.5 py-1.5 text-[11px] font-semibold text-emerald-200 cursor-pointer"
              >
                <Trophy className="w-3 h-3" />
                <span>View Board</span>
              </button>
            )}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
