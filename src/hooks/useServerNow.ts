import { useEffect, useState } from 'react';

interface ServerTimePayload {
  serverNowMs?: number;
}

let cachedOffsetMs: number | null = null;
let inflightSync: Promise<number> | null = null;

/**
 * Fetches authoritative server time from /api/time and returns an offset
 * relative to Date.now() so changing the device clock cannot bypass quotas.
 */
export async function syncServerClockOffset(force = false): Promise<number> {
  if (!force && cachedOffsetMs !== null) return cachedOffsetMs;
  if (inflightSync) return inflightSync;

  inflightSync = (async () => {
    try {
      const reqStart = Date.now();
      const res = await fetch('/api/time', {
        method: 'GET',
        cache: 'no-store',
        headers: { Accept: 'application/json' },
      });
      if (res.ok) {
        const data = (await res.json()) as ServerTimePayload;
        if (typeof data.serverNowMs === 'number' && Number.isFinite(data.serverNowMs)) {
          const reqEnd = Date.now();
          const midpoint = Math.round((reqStart + reqEnd) / 2);
          cachedOffsetMs = data.serverNowMs - midpoint;
          return cachedOffsetMs;
        }
      }
      // Fallback to HTTP Date header if JSON payload is unavailable
      const dateHeader = res.headers.get('date');
      if (dateHeader) {
        const parsed = Date.parse(dateHeader);
        if (Number.isFinite(parsed)) {
          cachedOffsetMs = parsed - Date.now();
          return cachedOffsetMs;
        }
      }
    } catch {
      // Offline / unreachable: preserve last known offset or fall back to 0
    } finally {
      inflightSync = null;
    }
    return cachedOffsetMs ?? 0;
  })();

  return inflightSync;
}

export function getAuthoritativeNowMs(minKnownTimestampMs = 0): number {
  const adjusted = Date.now() + (cachedOffsetMs ?? 0);
  return Math.max(adjusted, minKnownTimestampMs || 0);
}

/**
 * React hook returning a live server-synced timestamp (in ms).
 * Automatically re-syncs when the tab returns to focus and ticks on an interval
 * so weekly ranked countdowns and auto-unlock transitions stay accurate.
 */
export function useServerNow(options?: {
  minKnownTimestampMs?: number;
  tickMs?: number;
}): number {
  const minKnown = options?.minKnownTimestampMs ?? 0;
  const tickMs = options?.tickMs ?? 1000;

  const [nowMs, setNowMs] = useState<number>(() => getAuthoritativeNowMs(minKnown));

  useEffect(() => {
    let active = true;

    const refreshFromServer = (force = false) => {
      void syncServerClockOffset(force).then((offset) => {
        if (!active) return;
        setNowMs(Math.max(Date.now() + offset, minKnown));
      });
    };

    refreshFromServer(false);

    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        refreshFromServer(true);
      }
    };
    document.addEventListener('visibilitychange', handleVisibility);

    const intervalId = window.setInterval(() => {
      setNowMs(getAuthoritativeNowMs(minKnown));
    }, tickMs);

    return () => {
      active = false;
      document.removeEventListener('visibilitychange', handleVisibility);
      window.clearInterval(intervalId);
    };
  }, [minKnown, tickMs]);

  return nowMs;
}
