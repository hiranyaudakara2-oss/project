import { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  ArrowLeft,
  Bell,
  CalendarClock,
  CheckCircle2,
  Crown,
  Database,
  Edit3,
  FileText,
  KeyRound,
  Layers,
  Monitor,
  Plus,
  Search,
  ShieldAlert,
  ShieldCheck,
  Tag,
  Trash2,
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
import { useIsDesktopDevice } from '../lib/device';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import { uploadImageToImgBB } from '../lib/imgbb';
import { seedStarterArenaContent } from '../lib/seedStarterData';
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
}

export function AdminDashboard({ onExit }: AdminDashboardProps) {
  const {
    firebaseUser,
    isAdmin,
    appSettings,
    authError,
    loginWithGoogle,
    loginWithEmail,
    logout,
  } = useAuth();
  const isDesktop = useIsDesktopDevice();

  const [tab, setTab] = useState<AdminTab>('maintenance');
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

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

  // Real-time onSnapshot listeners across Admin collections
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

  // --- 1. Strict Device Restriction Check (Desktop / Laptop Only) ---
  if (!isDesktop) {
    return (
      <div className="min-h-screen arena-backdrop text-slate-100 flex items-center justify-center p-6">
        <div className="w-full max-w-md glass-panel-accent rounded-3xl p-7 text-center space-y-4">
          <div className="mx-auto w-12 h-12 rounded-2xl bg-amber-500/15 border border-amber-400/35 flex items-center justify-center text-amber-400">
            <Monitor className="w-6 h-6" />
          </div>
          <h1 className="font-display text-lg font-bold text-white tracking-wide">
            Admin Panel is only accessible from a Laptop or Desktop computer
          </h1>
          <p className="text-xs text-slate-400 leading-relaxed">
            For security and full CMS control, please access the Admin Console on a desktop or laptop browser (1024px+ viewport with mouse/trackpad input).
          </p>
          <button
            type="button"
            onClick={onExit}
            className="w-full min-h-[46px] rounded-xl btn-arena-primary text-sm font-semibold text-white cursor-pointer"
          >
            Return to Game Home
          </button>
        </div>
      </div>
    );
  }

  // --- 2. Cross-Device Cloud Admin Authentication Gate ---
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
      <div className="min-h-screen arena-backdrop text-slate-100 flex items-center justify-center p-6">
        <div className="w-full max-w-md glass-panel-accent rounded-3xl p-7 sm:p-8 space-y-5">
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

  return (
    <div className="min-h-screen arena-backdrop text-slate-100 flex">
      {/* Desktop Admin Sidebar */}
      <aside className="sticky top-0 h-screen w-64 shrink-0 bg-[#070B14]/82 backdrop-blur-2xl border-r border-white/[0.08] p-5 flex flex-col justify-between overflow-y-auto">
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
            {(
              [
                ['maintenance', 'Setup & Admins', Wrench],
                ['quiz', 'Quiz & Subjects', Layers],
                ['events', 'Event Tournaments', CalendarClock],
                ['ranked', 'Rank & Live Rooms', Activity],
                ['notifications', 'Notifications', Bell],
                ['version', 'App Version', Tag],
                ['players', 'Player Management', Users],
                ['logs', 'Audit Logs', FileText],
              ] as Array<[AdminTab, string, typeof Wrench]>
            ).map(([id, label, Icon]) => (
              <button
                key={id}
                type="button"
                onClick={() => setTab(id)}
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

        <button
          type="button"
          onClick={onExit}
          className="w-full flex items-center justify-center gap-2 rounded-xl glass-inset hover:border-cyan-400/45 py-2.5 text-xs font-semibold text-slate-200 cursor-pointer shrink-0 mt-4 transition-colors"
        >
          <ArrowLeft className="w-4 h-4" />
          Exit to Player View
        </button>
      </aside>

      {/* Main Admin Workspace */}
      <main className="flex-1 p-8 max-w-6xl space-y-6">
        {statusMsg && (
          <div className="rounded-xl bg-emerald-500/10 border border-emerald-500/40 px-4 py-3 text-xs text-emerald-300 flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4" />
            {statusMsg}
          </div>
        )}
        {errorMsg && (
          <div className="rounded-xl bg-rose-500/10 border border-rose-500/40 px-4 py-3 text-xs text-rose-300">
            {errorMsg}
          </div>
        )}

        {/* 1. MAINTENANCE, STARTER SEED & CLOUD ADMINS */}
        {tab === 'maintenance' && (
          <div className="space-y-6">
            <div className="rounded-2xl bg-[#0B1221]/85 backdrop-blur-xl border border-cyan-500/20 p-6 flex items-center justify-between gap-4">
              <div>
                <h2 className="font-display text-xl font-bold text-white flex items-center gap-2">
                  <Database className="w-5 h-5 text-cyan-400" />
                  Starter Tech Question Bank
                </h2>
                <p className="text-xs text-slate-400 mt-1">
                  Populate 3 subjects, 30 published tech questions, Season 1 ranked config, and a launch event if the database is empty.
                </p>
              </div>
              <button
                type="button"
                onClick={() => void handleSeedStarter()}
                className="rounded-xl bg-gradient-to-r from-blue-600 to-cyan-500 hover:from-blue-500 hover:to-cyan-400 px-5 py-2.5 text-xs font-semibold text-white shrink-0 cursor-pointer"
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

              <div className="grid grid-cols-2 gap-4">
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
              <form onSubmit={handleGrantAdmin} className="grid grid-cols-4 gap-3">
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
            <div className="grid grid-cols-12 gap-6">
              <form
                onSubmit={handleSaveSubject}
                className="col-span-5 rounded-2xl bg-[#0B1221]/85 backdrop-blur-xl border border-cyan-500/20 p-5 space-y-3 h-fit"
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

              <div className="col-span-7 rounded-2xl bg-[#0B1221]/85 backdrop-blur-xl border border-cyan-500/20 p-5 space-y-3">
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

              <div className="grid grid-cols-5 gap-3">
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

              <div className="grid grid-cols-2 gap-3">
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

              <div className="grid grid-cols-3 gap-3">
                <input
                  type="text"
                  placeholder="Explanation shown after answer"
                  value={qExplanation}
                  onChange={(e) => setQExplanation(e.target.value)}
                  className="col-span-2 rounded-xl bg-[#070B14] border border-slate-800 px-3.5 py-2 text-sm text-white"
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
              <div className="flex items-center justify-between gap-3">
                <h2 className="font-display text-lg font-bold text-white">
                  Question Bank ({filteredQuestions.length})
                </h2>
                <div className="flex items-center gap-2">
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
              <div className="grid grid-cols-2 gap-3">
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
              <div className="grid grid-cols-3 gap-3">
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

        {/* 4. RANKED SEASONS & LIVE MATCH MONITORING */}
        {tab === 'ranked' && (
          <div className="space-y-6">
            <form
              onSubmit={handleCreateSeason}
              className="rounded-2xl bg-[#0B1221]/85 backdrop-blur-xl border border-cyan-500/20 p-6 space-y-4"
            >
              <h2 className="font-display text-lg font-bold text-white flex items-center gap-2">
                <Crown className="w-5 h-5 text-amber-400" />
                Rank Mode Season Configuration
              </h2>
              <div className="grid grid-cols-3 gap-3">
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
        )}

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
              <div className="grid grid-cols-3 gap-3">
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
              <div className="flex items-center gap-3">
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
            <div className="grid grid-cols-2 gap-4">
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
          <div className="grid grid-cols-12 gap-6">
            <div className="col-span-7 rounded-2xl bg-[#0B1221]/85 backdrop-blur-xl border border-cyan-500/20 p-5 space-y-4">
              <div className="flex items-center justify-between gap-3">
                <h2 className="font-display text-lg font-bold text-white">
                  Registered Players ({filteredPlayers.length})
                </h2>
                <input
                  type="text"
                  placeholder="Search name or Player ID..."
                  value={playerSearch}
                  onChange={(e) => setPlayerSearch(e.target.value)}
                  className="rounded-xl bg-[#070B14] border border-slate-800 px-3.5 py-2 text-xs text-white"
                />
              </div>
              <div className="space-y-2 max-h-[500px] overflow-y-auto">
                {filteredPlayers.map((p) => (
                  <div
                    key={p.uid}
                    className="flex items-center justify-between rounded-xl bg-[#070B14] border border-slate-800 p-3"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <img
                        src={p.avatarUrl}
                        alt={p.displayName}
                        referrerPolicy="no-referrer"
                        className="w-9 h-9 rounded-lg object-cover"
                      />
                      <div className="min-w-0">
                        <div className="text-sm font-semibold text-white truncate">
                          {p.displayName}{' '}
                          {p.isSuspended ? (
                            <span className="text-rose-400 text-xs">(Suspended)</span>
                          ) : null}
                        </div>
                        <div className="text-xs text-slate-400 font-mono-num">
                          ID {p.playerId} · Lv.{p.level} · {p.xp} XP · {p.rankPoints} RP
                        </div>
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => void handleInspectPlayer(p)}
                        className="rounded-lg bg-slate-800 px-3 py-1.5 text-xs text-cyan-300 cursor-pointer"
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
                ))}
              </div>
            </div>

            <div className="col-span-5 rounded-2xl bg-[#0B1221]/85 backdrop-blur-xl border border-cyan-500/20 p-5 space-y-4 h-fit">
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
                  <div className="rounded-xl bg-[#070B14] border border-slate-800 p-3 space-y-1 font-mono-num text-slate-300">
                    <div>Level {inspectedPlayer.pub.level} · {inspectedPlayer.pub.xp} XP</div>
                    <div>Games: {inspectedPlayer.pub.gamesPlayed} · Wins: {inspectedPlayer.pub.gamesWon}</div>
                    <div>Accuracy: {inspectedPlayer.pub.accuracy}%</div>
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
          <div className="rounded-2xl bg-[#0B1221]/85 backdrop-blur-xl border border-cyan-500/20 p-6 space-y-3">
            <h2 className="font-display text-lg font-bold text-white">
              Administrative Audit Log ({logs.length})
            </h2>
            <div className="space-y-2 max-h-[540px] overflow-y-auto">
              {logs.map((l) => (
                <div
                  key={l.id}
                  className="flex items-center justify-between rounded-xl bg-[#070B14] border border-slate-800 px-4 py-3 text-xs"
                >
                  <div>
                    <span className="font-mono-num font-bold text-cyan-300">{l.action}</span>
                    <span className="text-slate-400 mx-2">·</span>
                    <span className="text-slate-200">{l.details}</span>
                  </div>
                  <div className="text-slate-400 font-mono-num">
                    {l.adminEmail} · {l.createdAt?.toDate().toLocaleString() || 'Just now'}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
