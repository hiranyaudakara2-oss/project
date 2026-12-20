import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  collection,
  doc,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  where,
} from 'firebase/firestore';
import { auth, db } from '../lib/firebase';
import type { ArenaNotification } from '../types/arena';

interface UseAnnouncementsOptions {
  uid: string | undefined;
  notificationsEnabled: boolean;
}

export function useAnnouncements({ uid, notificationsEnabled }: UseAnnouncementsOptions) {
  const [notifications, setNotifications] = useState<ArenaNotification[]>([]);
  const [readIds, setReadIds] = useState<Set<string>>(new Set());
  const [banner, setBanner] = useState<ArenaNotification | null>(null);

  const knownIdsRef = useRef<Set<string>>(new Set());
  const dismissedIdsRef = useRef<Set<string>>(new Set());
  const initialSnapshotDoneRef = useRef(false);
  const initialBannerTimerRef = useRef<number | null>(null);

  // Reset per-session state when switching accounts
  useEffect(() => {
    setReadIds(new Set());
    dismissedIdsRef.current = new Set();
    knownIdsRef.current = new Set();
    initialSnapshotDoneRef.current = false;
    setBanner(null);
    if (initialBannerTimerRef.current) {
      window.clearTimeout(initialBannerTimerRef.current);
      initialBannerTimerRef.current = null;
    }
  }, [uid]);

  useEffect(() => {
    if (!uid) {
      setNotifications([]);
      return;
    }

    const unsubNotifs = onSnapshot(
      query(
        collection(db, 'notifications'),
        where('isPublished', '==', true),
        limit(25)
      ),
      (snap) => {
        const nowMs = Date.now();
        const active = snap.docs
          .map((d) => ({ id: d.id, ...(d.data() as Omit<ArenaNotification, 'id'>) }))
          .filter((n) => !n.expiresAt || n.expiresAt.toMillis() > nowMs)
          .sort((a, b) => (b.createdAt?.toMillis() || 0) - (a.createdAt?.toMillis() || 0))
          .slice(0, 8);

        setNotifications(active);

        if (!initialSnapshotDoneRef.current) {
          initialSnapshotDoneRef.current = true;
          active.forEach((n) => knownIdsRef.current.add(n.id));
          return;
        }

        // Detect brand-new live published announcements and show animated slide-down banner
        const fresh = active.find(
          (n) => !knownIdsRef.current.has(n.id) && !dismissedIdsRef.current.has(n.id)
        );
        active.forEach((n) => knownIdsRef.current.add(n.id));

        if (fresh && notificationsEnabled) {
          setBanner(fresh);
        }
      },
      () => {
        // Ignore transient offline/permission listener warnings
      }
    );

    if (!auth.currentUser) {
      return () => unsubNotifs();
    }

    const unsubRead = onSnapshot(
      query(collection(db, 'users', uid, 'readNotifications'), limit(30)),
      (snap) => {
        setReadIds(new Set(snap.docs.map((d) => d.id)));
      },
      () => {}
    );

    return () => {
      unsubNotifs();
      unsubRead();
    };
  }, [uid, notificationsEnabled]);

  const markRead = useCallback(
    async (notifId: string) => {
      setReadIds((prev) => {
        if (prev.has(notifId)) return prev;
        const next = new Set(prev);
        next.add(notifId);
        return next;
      });
      if (!uid || !auth.currentUser) return;
      try {
        await setDoc(doc(db, 'users', uid, 'readNotifications', notifId), {
          readAt: serverTimestamp(),
        });
      } catch {
        // Non-critical read marker failure
      }
    },
    [uid]
  );

  const dismissBanner = useCallback(() => {
    setBanner((curr) => {
      if (curr) dismissedIdsRef.current.add(curr.id);
      return null;
    });
  }, []);

  const unreadCount = useMemo(
    () => notifications.filter((n) => !readIds.has(n.id)).length,
    [notifications, readIds]
  );

  // Surface the newest unread announcement once per session when the player logs in
  const initialUnreadShownRef = useRef(false);
  useEffect(() => {
    initialUnreadShownRef.current = false;
  }, [uid]);

  useEffect(() => {
    if (!uid || !notificationsEnabled || initialUnreadShownRef.current) return;
    if (notifications.length === 0) return;

    const latestUnread = notifications.find(
      (n) => !readIds.has(n.id) && !dismissedIdsRef.current.has(n.id)
    );
    if (!latestUnread) return;

    initialUnreadShownRef.current = true;
    initialBannerTimerRef.current = window.setTimeout(() => {
      setBanner((curr) => curr ?? latestUnread);
    }, 950);

    return () => {
      if (initialBannerTimerRef.current) {
        window.clearTimeout(initialBannerTimerRef.current);
        initialBannerTimerRef.current = null;
      }
    };
  }, [uid, notificationsEnabled, notifications, readIds]);

  return {
    notifications,
    readIds,
    unreadCount,
    banner,
    markRead,
    dismissBanner,
  };
}
