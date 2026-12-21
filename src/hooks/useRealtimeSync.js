import { useEffect, useRef } from 'react';
import { SYNC_CHANNEL_NAME, SYNC_EVENT_NAME } from '../lib/api';

const VISIBILITY_THROTTLE_MS = 120000; // Sinkron remote maks 1x per 2 menit saat balik ke tab

/**
 * Sinkronisasi ZERO-POLLING untuk hemat 100% kuota Neon Free Plan selamanya.
 * Tidak memakai timer interval background (database otomatis sleep saat toko sepi).
 * Tetap sinkron instan antar tab (BroadcastChannel / custom event), saat reconnect,
 * dan maksimal 1x per 2 menit ketika tab/aplikasi kembali terlihat.
 */
export function useRealtimeSync(tables, onDataChanged) {
  const callbackRef = useRef(onDataChanged);

  useEffect(() => {
    callbackRef.current = onDataChanged;
  }, [onDataChanged]);

  const rawList = Array.isArray(tables)
    ? tables
    : typeof tables === 'string'
    ? tables.split(',')
    : [];

  const tableListKey = Array.from(
    new Set(rawList.map((t) => String(t || '').trim()).filter(Boolean))
  )
    .sort()
    .join(',');

  useEffect(() => {
    if (!tableListKey) return;

    const watchedSet = new Set(tableListKey.split(','));
    let active = true;
    let debounceTimer = null;
    let lastSyncAt = Date.now();

    const triggerSync = (eventTables = null, { force = false } = {}) => {
      if (!active) return;
      if (Array.isArray(eventTables) && eventTables.length > 0) {
        const relevant = eventTables.some((t) => watchedSet.has(String(t || '').trim()));
        if (!relevant) return;
      }
      if (!force && Date.now() - lastSyncAt < VISIBILITY_THROTTLE_MS) {
        return;
      }
      lastSyncAt = Date.now();
      if (debounceTimer) clearTimeout(debounceTimer);
      debounceTimer = setTimeout(() => {
        if (active && typeof callbackRef.current === 'function') {
          callbackRef.current();
        }
      }, 180);
    };

    const handleLocalEvent = (e) => triggerSync(e?.detail?.tables || null, { force: true });
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible' && navigator.onLine !== false) {
        triggerSync(null, { force: false });
      }
    };
    const handleOnline = () => triggerSync(null, { force: true });

    let channel = null;
    try {
      if (typeof BroadcastChannel !== 'undefined') {
        channel = new BroadcastChannel(SYNC_CHANNEL_NAME);
        channel.onmessage = (msg) => triggerSync(msg?.data?.tables || null, { force: true });
      }
    } catch {
      channel = null;
    }

    window.addEventListener(SYNC_EVENT_NAME, handleLocalEvent);
    window.addEventListener('online', handleOnline);
    document.addEventListener('visibilitychange', handleVisibilityChange);

    return () => {
      active = false;
      if (debounceTimer) clearTimeout(debounceTimer);
      window.removeEventListener(SYNC_EVENT_NAME, handleLocalEvent);
      window.removeEventListener('online', handleOnline);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      if (channel) {
        try {
          channel.close();
        } catch {
          // Abaikan
        }
      }
    };
  }, [tableListKey]);
}
