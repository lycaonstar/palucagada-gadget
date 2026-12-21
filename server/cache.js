const MAX_CACHE_KEYS = 250;
const dataCache = globalThis.__palucagadaDataCache || new Map();
globalThis.__palucagadaDataCache = dataCache;

export function getServerCache(key) {
  const k = String(key);
  const entry = dataCache.get(k);
  if (!entry) return undefined;
  if (entry.expiresAt <= Date.now()) {
    dataCache.delete(k);
    return undefined;
  }
  return entry.value;
}

export function setServerCache(key, value, ttlMs = 20000) {
  const k = String(key);
  if (dataCache.size >= MAX_CACHE_KEYS && !dataCache.has(k)) {
    const oldestKey = dataCache.keys().next().value;
    if (oldestKey !== undefined) dataCache.delete(oldestKey);
  }
  dataCache.set(k, { value, expiresAt: Date.now() + ttlMs });
}

export function invalidateServerCache(prefixes = []) {
  if (!Array.isArray(prefixes) || prefixes.length === 0) {
    dataCache.clear();
    return;
  }
  for (const key of Array.from(dataCache.keys())) {
    if (prefixes.some((prefix) => key.startsWith(prefix))) {
      dataCache.delete(key);
    }
  }
}
