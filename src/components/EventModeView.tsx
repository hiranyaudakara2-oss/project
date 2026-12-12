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
  const [serverOffsetMs, setServerOffsetMs] = useState(0);
  const [nowMs, setNowMs] = useState(Date.now());
  const [playingEvent, setPlayingEvent] = useState<ArenaEvent | null>(null);
  const [eventQuestions, setEventQuestions] = useState<Question[]>([]);

  // Sync server clock for accurate event start/end enforcement
  useEffect(() => {
    fetch('/api/health')
      .then((r) => r.json())
      .then((d: { serverTime?: number }) => {
        if (d.serverTime) setServerOffsetMs(d.serverTime - Date.now());
      })
      .catch(() => {});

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
    <div className="space-y-5">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="font-display text-2xl font-bold text-white">Event Mode</h2>
          <p className="text-sm text-slate-400">
            Official scheduled tournaments with live countdowns and event podiums.
          </p>
        </div>
        <button
          type="button"
          onClick={onBack}
          className="rounded-xl border border-slate-800 hover:border-slate-700 px-4 py-2 text-xs font-semibold text-slate-300 min-h-[40px] cursor-pointer"
        >
          Back
        </button>
      </div>

      {events.length === 0 ? (
        <div className="rounded-2xl bg-[#0D1323] border border-slate-800 p-8 text-center text-sm text-slate-400">
          No published events right now. Administrators schedule special tournaments here.
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          {/* Event Cards */}
          <div className="lg:col-span-7 space-y-4">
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
                  className={`rounded-2xl bg-[#0D1323] border overflow-hidden transition-all cursor-pointer ${
                    isSelected ? 'border-blue-500/60' : 'border-slate-800 hover:border-slate-700'
                  }`}
                >
                  <div className="relative h-40 w-full overflow-hidden">
                    <img
                      src={evt.bannerUrl || EVENT_BANNER_URL}
                      alt={evt.title}
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover"
                    />
                    <div className="absolute inset-0 bg-gradient-to-t from-[#0D1323] via-[#0D1323]/40 to-transparent" />
                    <div className="absolute bottom-3 left-4 right-4 flex items-center justify-between gap-2 text-xs">
                      <span
                        className={`font-semibold uppercase tracking-wide ${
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
                      <span className="font-mono-num text-slate-200 flex items-center gap-1">
                        <Clock className="w-3.5 h-3.5" />
                        {status === 'upcoming'
                          ? `Starts in ${formatDuration(startMs - nowMs)}`
                          : status === 'active'
                            ? `Ends in ${formatDuration(endMs - nowMs)}`
                            : 'Ended'}
                      </span>
                    </div>
                  </div>

                  <div className="p-5 space-y-3">
                    <h3 className="font-display text-xl font-bold text-white">{evt.title}</h3>
                    <p className="text-xs text-slate-300 leading-relaxed">{evt.description}</p>

                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-400">
                      <span className="flex items-center gap-1">
                        <Calendar className="w-3.5 h-3.5 text-blue-400" />
                        {new Date(startMs).toLocaleDateString()} – {new Date(endMs).toLocaleDateString()}
                      </span>
                      <span className="text-amber-300">{evt.rewardText}</span>
                    </div>

                    <div className="pt-2">
                      <button
                        type="button"
                        disabled={status !== 'active' || alreadyEntered}
                        onClick={(e) => {
                          e.stopPropagation();
                          void handleJoinEvent(evt);
                        }}
                        className="w-full min-h-[44px] flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-500 hover:to-indigo-500 disabled:opacity-45 disabled:cursor-not-allowed text-sm font-semibold text-white cursor-pointer"
                      >
                        <Play className="w-4 h-4" />
                        {alreadyEntered
                          ? 'Entry Submitted'
                          : status === 'active'
                            ? 'Enter Active Event'
                            : status === 'upcoming'
                              ? 'Opens Soon'
                              : 'Event Closed'}
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Event Specific Leaderboard */}
          <div className="lg:col-span-5 rounded-2xl bg-[#0D1323] border border-slate-800 p-5 space-y-4 h-fit">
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
              <div className="text-xs text-slate-400 border-b border-slate-800 pb-3">
                {selectedEvent.title} · {selectedEvent.rulesText}
              </div>
            )}

            {participants.length === 0 ? (
              <div className="rounded-xl bg-[#090E1B] border border-slate-800 p-4 text-xs text-slate-400">
                No participants have completed this event yet. Be the first on the podium!
              </div>
            ) : (
              <div className="space-y-2 max-h-96 overflow-y-auto">
                {participants.map((p, idx) => (
                  <div
                    key={p.id}
                    className="flex items-center justify-between rounded-xl bg-[#090E1B] border border-slate-800 p-3"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <span className="font-mono-num text-xs font-bold text-slate-300 w-6">
                        #{idx + 1}
                      </span>
                      <img
                        src={p.avatarUrl}
                        alt={p.displayName}
                        referrerPolicy="no-referrer"
                        className="w-8 h-8 rounded-lg object-cover"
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
                    <div className="font-mono-num text-sm font-bold text-blue-300">
                      {p.score}/{p.totalQuestions}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
