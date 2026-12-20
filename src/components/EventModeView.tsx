import { useEffect, useState } from 'react';
import { Calendar, Clock, Play, Trophy, Users } from 'lucide-react';
import {
  collection,
  getDocs,
  limit,
  onSnapshot,
  query,
  where,
} from 'firebase/firestore';
import { db } from '../lib/firebase';
import { arenaAudio } from '../lib/audio';
import { EVENT_BANNER_URL } from '../lib/progression';
import type { ArenaEvent, EventParticipant, Question, UserPublic } from '../types/arena';
import { QuizPlayer } from './QuizPlayer';

interface EventModeViewProps {
  profile: UserPublic;
  allQuestions: Question[];
  onBack: () => void;
}

function formatDuration(ms: number): string {
  if (ms <= 0) return '00:00:00';
  const totalSec = Math.floor(ms / 1000);
  const days = Math.floor(totalSec / 86400);
  const hrs = Math.floor((totalSec % 86400) / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  if (days > 0) return `${days}d ${hrs}h ${mins}m`;
  return `${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function EventModeView({ profile, allQuestions, onBack }: EventModeViewProps) {
  const [events, setEvents] = useState<ArenaEvent[]>([]);
  const [selectedEvent, setSelectedEvent] = useState<ArenaEvent | null>(null);
  const [participants, setParticipants] = useState<EventParticipant[]>([]);
  const [serverOffsetMs] = useState(0);
  const [nowMs, setNowMs] = useState(Date.now());
  const [playingEvent, setPlayingEvent] = useState<ArenaEvent | null>(null);
  const [eventQuestions, setEventQuestions] = useState<Question[]>([]);
  const [mobileEventTab, setMobileEventTab] = useState<'events' | 'leaderboard'>('events');

  // Sync clock for accurate event start/end enforcement
  useEffect(() => {
    const timer = window.setInterval(() => {
      setNowMs(Date.now() + serverOffsetMs);
    }, 1000);
    return () => window.clearInterval(timer);
  }, [serverOffsetMs]);

  useEffect(() => {
    const q = query(
      collection(db, 'events'),
      where('isPublished', '==', true),
      limit(20)
    );
    const unsub = onSnapshot(
      q,
      (snap) => {
        const list = snap.docs
          .map((d) => ({
            id: d.id,
            ...(d.data() as Omit<ArenaEvent, 'id'>),
          }))
          .sort((a, b) => (b.startAt?.toMillis() || 0) - (a.startAt?.toMillis() || 0));
        setEvents(list);
        if (!selectedEvent && list.length > 0) {
          setSelectedEvent(list[0]);
        }
      },
      () => {}
    );
    return unsub;
  }, [selectedEvent]);

  // Live event leaderboard listener
  useEffect(() => {
    if (!selectedEvent) return;
    const q = query(
      collection(db, 'eventParticipants'),
      where('score', '>=', 0),
      limit(100)
    );
    const unsub = onSnapshot(
      q,
      (snap) => {
        const list = snap.docs
          .map((d) => ({ id: d.id, ...(d.data() as Omit<EventParticipant, 'id'>) }))
          .filter((p) => p.eventId === selectedEvent.id)
          .sort((a, b) => b.score - a.score || a.timeSpentSec - b.timeSpentSec)
          .slice(0, 30);
        setParticipants(list);
      },
      () => {}
    );
    return unsub;
  }, [selectedEvent]);

  const handleJoinEvent = async (evt: ArenaEvent) => {
    arenaAudio.playClick();
    let qList = allQuestions.filter((q) => evt.questionIds.includes(q.id));
    if (qList.length === 0) {
      const snap = await getDocs(
        query(
          collection(db, 'questions'),
          where('eventId', '==', evt.id),
          where('status', '==', 'published'),
          limit(25)
        )
      ).catch(() => null);
      if (snap) {
        qList = snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Question, 'id'>) }));
      }
    }
    if (qList.length === 0) {
      qList = allQuestions.filter((q) => q.status === 'published').slice(0, 10);
    }
    if (qList.length === 0) return;

    setEventQuestions(qList);
    setPlayingEvent(evt);
  };

  if (playingEvent && eventQuestions.length > 0) {
    return (
      <QuizPlayer
        mode="event"
        title={playingEvent.title}
        difficulty="hard"
        questions={eventQuestions}
        timePerQuestion={playingEvent.timePerQuestion || 20}
        profile={profile}
        eventId={playingEvent.id}
        onExit={() => setPlayingEvent(null)}
      />
    );
  }

  const getEventStatus = (evt: ArenaEvent): 'upcoming' | 'active' | 'closed' => {
    const start = evt.startAt?.toMillis() || 0;
    const end = evt.endAt?.toMillis() || 0;
    if (nowMs < start) return 'upcoming';
    if (nowMs > end) return 'closed';
    return 'active';
  };

  return (
    <div className="h-full flex flex-col min-h-0 gap-3 md:h-auto md:block md:space-y-5">
      <div className="shrink-0 flex items-center justify-between gap-3">
        <div className="min-w-0">
          <h2 className="font-display text-xl sm:text-3xl font-extrabold text-white tracking-tight">
            Event Mode
          </h2>
          <p className="text-xs sm:text-sm text-slate-400 truncate">
            Official tournaments with live countdowns &amp; podiums.
          </p>
        </div>
        <button
          type="button"
          onClick={onBack}
          className="shrink-0 rounded-xl glass-panel hover:border-white/20 px-4 py-2 text-xs font-semibold text-slate-300 hover:text-white min-h-[44px] md:min-h-[42px] cursor-pointer"
        >
          Back
        </button>
      </div>

      {events.length === 0 ? (
        <div className="glass-panel rounded-3xl p-8 text-center text-sm text-slate-400">
          No published events right now. Administrators schedule special tournaments here.
        </div>
      ) : (
        <>
          <div
            role="tablist"
            aria-label="Event sections"
            className="md:hidden shrink-0 grid grid-cols-2 gap-1 p-1 rounded-2xl glass-panel"
          >
            {(
              [
                { id: 'events', label: `Events (${events.length})` },
                { id: 'leaderboard', label: 'Leaderboard' },
              ] as const
            ).map((t) => (
              <button
                key={t.id}
                type="button"
                role="tab"
                aria-selected={mobileEventTab === t.id}
                onClick={() => {
                  arenaAudio.playClick();
                  setMobileEventTab(t.id);
                }}
                className={`min-h-[40px] rounded-xl text-xs font-semibold transition-all cursor-pointer ${
                  mobileEventTab === t.id ? 'btn-arena-primary text-white' : 'text-slate-400'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>

          <div className="flex-1 min-h-0 scroll-inner md:overflow-visible grid grid-cols-1 lg:grid-cols-12 gap-4 md:gap-5">
            {/* Event Cards */}
            <div
              className={`lg:col-span-7 space-y-4 ${
                mobileEventTab === 'events' ? 'block' : 'hidden md:block'
              }`}
            >
            {events.map((evt) => {
              const status = getEventStatus(evt);
              const startMs = evt.startAt?.toMillis() || 0;
              const endMs = evt.endAt?.toMillis() || 0;
              const isSelected = selectedEvent?.id === evt.id;
              const alreadyEntered = participants.some(
                (p) => p.eventId === evt.id && p.uid === profile.uid
              );

              return (
                <div
                  key={evt.id}
                  onClick={() => setSelectedEvent(evt)}
                  className={`rounded-3xl overflow-hidden transition-all cursor-pointer ${
                    isSelected ? 'glass-panel-accent' : 'glass-panel hover:border-white/20'
                  }`}
                >
                  <div className="relative h-44 w-full overflow-hidden bg-[#070B14]">
                    <img
                      src={evt.bannerUrl || EVENT_BANNER_URL}
                      alt={evt.title}
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover"
                    />
                    <div className="absolute inset-0 bg-gradient-to-t from-[#0B1221] via-[#0B1221]/45 to-transparent" />
                    <div className="absolute bottom-3 left-5 right-5 flex items-center justify-between gap-2 text-xs">
                      <span
                        className={`font-semibold uppercase tracking-wider ${
                          status === 'active'
                            ? 'text-emerald-300'
                            : status === 'upcoming'
                              ? 'text-amber-300'
                              : 'text-slate-400'
                        }`}
                      >
                        {status === 'active'
                          ? 'Live Now'
                          : status === 'upcoming'
                            ? 'Upcoming'
                            : 'Event Closed'}
                      </span>
                      <span className="font-mono-num text-slate-100 flex items-center gap-1.5">
                        <Clock className="w-3.5 h-3.5 text-cyan-400" />
                        {status === 'upcoming'
                          ? `Starts in ${formatDuration(startMs - nowMs)}`
                          : status === 'active'
                            ? `Ends in ${formatDuration(endMs - nowMs)}`
                            : 'Ended'}
                      </span>
                    </div>
                  </div>

                  <div className="p-5 sm:p-6 space-y-3.5">
                    <h3 className="font-display text-xl font-bold text-white">{evt.title}</h3>
                    <p className="text-xs sm:text-sm text-slate-300 leading-relaxed">
                      {evt.description}
                    </p>

                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-400">
                      <span className="flex items-center gap-1.5">
                        <Calendar className="w-3.5 h-3.5 text-cyan-400" />
                        {new Date(startMs).toLocaleDateString()} –{' '}
                        {new Date(endMs).toLocaleDateString()}
                      </span>
                      <span className="text-amber-300 font-medium">{evt.rewardText}</span>
                    </div>

                    <div className="pt-1">
                      <button
                        type="button"
                        disabled={status !== 'active' || alreadyEntered}
                        onClick={(e) => {
                          e.stopPropagation();
                          void handleJoinEvent(evt);
                        }}
                        className="w-full min-h-[46px] flex items-center justify-center gap-2 rounded-xl btn-arena-primary disabled:opacity-45 disabled:cursor-not-allowed text-sm font-semibold text-white cursor-pointer"
                      >
                        <Play className="w-4 h-4" />
                        <span>
                          {alreadyEntered
                            ? 'Entry Submitted'
                            : status === 'active'
                              ? 'Enter Active Event'
                              : status === 'upcoming'
                                ? 'Opens Soon'
                                : 'Event Closed'}
                        </span>
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Event Specific Leaderboard */}
          <div
            className={`lg:col-span-5 glass-panel rounded-2xl md:rounded-3xl p-4 sm:p-6 space-y-4 h-fit ${
              mobileEventTab === 'leaderboard' ? 'block' : 'hidden md:block'
            }`}
          >
            <div className="flex items-center justify-between">
              <h3 className="font-display text-lg font-bold text-white flex items-center gap-2">
                <Trophy className="w-4 h-4 text-amber-400" />
                Event Leaderboard
              </h3>
              <span className="font-mono-num text-xs text-slate-400 flex items-center gap-1">
                <Users className="w-3.5 h-3.5" />
                {participants.length}
              </span>
            </div>

            {selectedEvent && (
              <div className="text-xs text-slate-400 border-b border-white/[0.08] pb-3">
                {selectedEvent.title} · {selectedEvent.rulesText}
              </div>
            )}

            {participants.length === 0 ? (
              <div className="glass-inset rounded-xl p-4 text-xs text-slate-400">
                No participants have completed this event yet. Be the first on the podium!
              </div>
            ) : (
              <div className="divide-y divide-white/[0.06] max-h-96 overflow-y-auto">
                {participants.map((p, idx) => (
                  <div
                    key={p.id}
                    className="flex items-center justify-between py-3 first:pt-0 last:pb-0"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <span className="font-mono-num text-xs font-bold text-slate-300 w-6 shrink-0">
                        #{idx + 1}
                      </span>
                      <img
                        src={p.avatarUrl}
                        alt={p.displayName}
                        referrerPolicy="no-referrer"
                        className="w-8 h-8 rounded-lg object-cover border border-white/10 shrink-0"
                      />
                      <div className="min-w-0">
                        <div className="text-xs font-semibold text-white truncate">
                          {p.displayName}
                        </div>
                        <div className="text-[11px] text-slate-400 font-mono-num">
                          {p.accuracy}% · {p.timeSpentSec}s
                        </div>
                      </div>
                    </div>
                    <div className="font-mono-num text-sm font-bold text-cyan-300 shrink-0">
                      {p.score}/{p.totalQuestions}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
        </>
      )}
    </div>
  );
}
