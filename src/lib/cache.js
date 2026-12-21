const memoryCache = new Map();

export function getCache(key) {
  const entry = memoryCache.get(String(key));
  return entry ? entry.data : undefined;
}

export function setCache(key, data) {
  memoryCache.set(String(key), { data, updatedAt: Date.now() });
}

export function clearCache(prefix = '') {
  if (!prefix) {
    memoryCache.clear();
    return;
  }
  const cleanPrefix = String(prefix);
  for (const key of memoryCache.keys()) {
    if (key.startsWith(cleanPrefix)) {
      memoryCache.delete(key);
    }
  }
}

export function invalidateCacheForTables(tables = []) {
  const list = Array.isArray(tables) ? tables : [tables];
  for (const raw of list) {
    const t = String(raw || '').trim();
    if (t === 'units') {
      clearCache('stats');
      clearCache('aktivitas:');
      clearCache('so_init:');
    } else if (t === 'so_sessions') {
      clearCache('aktivitas:');
      clearCache('so_init:');
    } else if (t === 'inbound_logs') {
      clearCache('aktivitas:');
    } else if (t === 'supervisor_audit_logs') {
      clearCache('aktivitas:');
    } else if (t === 'users') {
      clearCache('users');
    }
  }
}
