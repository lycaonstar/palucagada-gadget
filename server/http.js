import { query } from './db.js';
import {
  SESSION_COOKIE_NAME,
  formatUser,
  parseCookies,
  verifySessionToken,
} from './auth.js';

const MAX_JSON_BODY_BYTES = 262144; // 256 KB
const USER_CACHE_TTL_MS = 120000; // 2 menit cache ringan + tetap langsung gugur saat revoke/update
const CSRF_HEADER_NAME = 'x-requested-with';
const CSRF_HEADER_VALUE = 'palucagada-app';

const userAuthCache = globalThis.__palucagadaUserCache || new Map();
globalThis.__palucagadaUserCache = userAuthCache;

export function invalidateUserAuthCache(userId = null) {
  if (userId === null || userId === undefined) {
    userAuthCache.clear();
    return;
  }
  userAuthCache.delete(String(userId));
}

export function sendJson(res, status, data) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(data));
}

export function getQuery(req) {
  try {
    const url = new URL(req.url || '/', 'http://localhost');
    return url.searchParams;
  } catch {
    return new URLSearchParams();
  }
}

export function getClientIp(req) {
  const cfIp = req?.headers?.['cf-connecting-ip'];
  if (typeof cfIp === 'string' && cfIp.trim()) {
    return cfIp.trim().slice(0, 64);
  }
  const forwarded = req?.headers?.['x-forwarded-for'];
  if (typeof forwarded === 'string' && forwarded.trim()) {
    return forwarded.split(',')[0].trim().slice(0, 64);
  }
  const realIp = req?.headers?.['x-real-ip'];
  if (typeof realIp === 'string' && realIp.trim()) {
    return realIp.trim().slice(0, 64);
  }
  return String(req?.socket?.remoteAddress || 'unknown').slice(0, 64);
}

export function verifyMutationOrigin(req, res) {
  const method = String(req?.method || 'GET').toUpperCase();
  if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') {
    return true;
  }

  const reqWith = String(req?.headers?.[CSRF_HEADER_NAME] || '').trim().toLowerCase();
  if (reqWith !== CSRF_HEADER_VALUE) {
    sendJson(res, 403, { error: 'Permintaan tidak valid atau ditolak demi keamanan.' });
    return false;
  }

  const origin = req?.headers?.origin;
  if (origin) {
    try {
      const parsedOrigin = new URL(String(origin));
      const isCapacitorNative =
        parsedOrigin.hostname === 'localhost' &&
        (parsedOrigin.protocol === 'https:' ||
          parsedOrigin.protocol === 'capacitor:' ||
          parsedOrigin.protocol === 'http:');
      const originHost = parsedOrigin.host.toLowerCase();
      const expectedHost = String(
        req?.headers?.['x-forwarded-host'] || req?.headers?.host || ''
      )
        .split(',')[0]
        .trim()
        .toLowerCase();

      if (!isCapacitorNative && expectedHost && originHost !== expectedHost) {
        sendJson(res, 403, { error: 'Permintaan lintas-situs ditolak demi keamanan.' });
        return false;
      }
    } catch {
      sendJson(res, 403, { error: 'Origin permintaan tidak valid.' });
      return false;
    }
  }

  return true;
}

export async function readJsonBody(req) {
  if (req?.body && typeof req.body === 'object' && !Buffer.isBuffer(req.body)) {
    const serialized = JSON.stringify(req.body);
    if (Buffer.byteLength(serialized, 'utf8') > MAX_JSON_BODY_BYTES) {
      const err = new Error('Ukuran data permintaan terlalu besar.');
      err.statusCode = 413;
      throw err;
    }
    return req.body;
  }
  if (typeof req?.body === 'string') {
    if (Buffer.byteLength(req.body, 'utf8') > MAX_JSON_BODY_BYTES) {
      const err = new Error('Ukuran data permintaan terlalu besar.');
      err.statusCode = 413;
      throw err;
    }
    try {
      return JSON.parse(req.body);
    } catch {
      return {};
    }
  }

  const chunks = [];
  let totalBytes = 0;
  for await (const chunk of req) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    totalBytes += buf.length;
    if (totalBytes > MAX_JSON_BODY_BYTES) {
      const err = new Error('Ukuran data permintaan terlalu besar.');
      err.statusCode = 413;
      throw err;
    }
    chunks.push(buf);
  }
  if (chunks.length === 0) return {};

  const raw = Buffer.concat(chunks).toString('utf8').trim();
  if (!raw) return {};
  try {
    return JSON.parse(raw);
  } catch {
    return {};
  }
}

export async function getAuthenticatedUser(req) {
  const cookies = parseCookies(req);
  let token = cookies[SESSION_COOKIE_NAME];
  if (!token) {
    const authHeader = String(req?.headers?.authorization || '').trim();
    if (authHeader.toLowerCase().startsWith('bearer ')) {
      token = authHeader.slice(7).trim();
    }
  }
  if (!token) return null;

  const payload = verifySessionToken(token);
  if (!payload?.sub) return null;

  const userId = String(payload.sub);
  const now = Date.now();
  const cached = userAuthCache.get(userId);

  let row = null;
  if (cached && cached.expiresAt > now) {
    row = cached.row;
  } else {
    const { rows } = await query(
      'SELECT id, email, nama, role, active, token_version FROM users WHERE id = $1 LIMIT 1',
      [userId]
    );
    row = rows[0] || null;
    if (row) {
      userAuthCache.set(userId, { row, expiresAt: now + USER_CACHE_TTL_MS });
      if (userAuthCache.size > 200) {
        const oldestKey = userAuthCache.keys().next().value;
        if (oldestKey !== undefined) userAuthCache.delete(oldestKey);
      }
    } else {
      userAuthCache.delete(userId);
    }
  }

  if (!row || !row.active) return null;

  const tokenVer = Number(payload.ver || 1);
  const dbVer = Number(row.token_version || 1);
  if (tokenVer !== dbVer) return null;

  return formatUser(row);
}

export async function requireAuth(req, res) {
  if (!verifyMutationOrigin(req, res)) return null;

  try {
    const user = await getAuthenticatedUser(req);
    if (!user) {
      sendJson(res, 401, {
        error: 'Sesi login tidak valid atau telah berakhir. Silakan masuk kembali.',
      });
      return null;
    }
    return user;
  } catch (err) {
    sendJson(res, err?.statusCode || 500, {
      error: err?.message || 'Gagal memverifikasi sesi login.',
    });
    return null;
  }
}

export async function requireSupervisor(req, res) {
  const user = await requireAuth(req, res);
  if (!user) return null;
  if (user.role !== 'supervisor') {
    sendJson(res, 403, { error: 'Akses ditolak: fitur ini khusus Supervisor.' });
    return null;
  }
  return user;
}

export async function checkRateLimit(
  key,
  { windowSeconds = 600 } = {}
) {
  try {
    if (Math.random() < 0.04) {
      query("DELETE FROM auth_rate_limits WHERE window_start < NOW() - INTERVAL '1 day'").catch(
        () => {}
      );
    }
    const { rows } = await query(
      `SELECT attempts, window_start, locked_until
       FROM auth_rate_limits
       WHERE key = $1
       LIMIT 1`,
      [String(key)]
    );
    const row = rows[0];
    if (!row) return { allowed: true, retryAfterSeconds: 0 };

    const nowMs = Date.now();
    if (row.locked_until) {
      const lockMs = new Date(row.locked_until).getTime();
      if (lockMs > nowMs) {
        return {
          allowed: false,
          retryAfterSeconds: Math.max(1, Math.ceil((lockMs - nowMs) / 1000)),
        };
      }
    }

    const windowMs = new Date(row.window_start).getTime();
    if (nowMs - windowMs > windowSeconds * 1000) {
      await query('DELETE FROM auth_rate_limits WHERE key = $1', [String(key)]);
    }

    return { allowed: true, retryAfterSeconds: 0 };
  } catch {
    // Jangan blokir operasional jika tabel belum siap
    return { allowed: true, retryAfterSeconds: 0 };
  }
}

export async function recordRateLimitFailure(
  key,
  { maxAttempts = 5, windowSeconds = 600, lockSeconds = 600 } = {}
) {
  try {
    const { rows } = await query(
      `INSERT INTO auth_rate_limits (key, attempts, window_start, locked_until)
       VALUES ($1, 1, NOW(), NULL)
       ON CONFLICT (key) DO UPDATE SET
         attempts = CASE
           WHEN auth_rate_limits.window_start < NOW() - ($2::int * INTERVAL '1 second')
             OR (auth_rate_limits.locked_until IS NOT NULL AND auth_rate_limits.locked_until <= NOW())
             THEN 1
           ELSE auth_rate_limits.attempts + 1
         END,
         window_start = CASE
           WHEN auth_rate_limits.window_start < NOW() - ($2::int * INTERVAL '1 second')
             OR (auth_rate_limits.locked_until IS NOT NULL AND auth_rate_limits.locked_until <= NOW())
             THEN NOW()
           ELSE auth_rate_limits.window_start
         END,
         locked_until = CASE
           WHEN (
             CASE
               WHEN auth_rate_limits.window_start < NOW() - ($2::int * INTERVAL '1 second')
                 OR (auth_rate_limits.locked_until IS NOT NULL AND auth_rate_limits.locked_until <= NOW())
                 THEN 1
               ELSE auth_rate_limits.attempts + 1
             END
           ) >= $3::int
             THEN NOW() + ($4::int * INTERVAL '1 second')
           ELSE NULL
         END
       RETURNING attempts, locked_until`,
      [String(key), windowSeconds, maxAttempts, lockSeconds]
    );
    const row = rows[0];
    if (row?.locked_until) {
      const retryAfterSeconds = Math.max(
        1,
        Math.ceil((new Date(row.locked_until).getTime() - Date.now()) / 1000)
      );
      return { locked: true, retryAfterSeconds };
    }
    return { locked: false, attempts: Number(row?.attempts || 1) };
  } catch {
    return { locked: false, attempts: 1 };
  }
}

export async function clearRateLimit(key) {
  try {
    await query('DELETE FROM auth_rate_limits WHERE key = $1', [String(key)]);
  } catch {
    // Abaikan
  }
}

export function sanitizeUnitForRole(unit, isSupervisor) {
  if (!unit || isSupervisor) return unit;
  const { kode: _kode, imei: _imei, ...safeUnit } = unit;
  return safeUnit;
}

export function sanitizeSoSessionForRole(so, isSupervisor) {
  if (!so || isSupervisor) return so;
  return {
    ...so,
    ditemukan_units: Array.isArray(so.ditemukan_units)
      ? so.ditemukan_units.map((u) => sanitizeUnitForRole(u, false))
      : [],
    tidak_ditemukan_units: Array.isArray(so.tidak_ditemukan_units)
      ? so.tidak_ditemukan_units.map((u) => sanitizeUnitForRole(u, false))
      : [],
    dobel_scans: Array.isArray(so.dobel_scans)
      ? so.dobel_scans.map((entry) => {
          if (!entry || typeof entry !== 'object') return entry;
          const { kode: _kode, imei: _imei, ...safeEntry } = entry;
          return safeEntry;
        })
      : [],
  };
}

export function getTodayDateWIB() {
  return new Intl.DateTimeFormat('en-CA', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    timeZone: 'Asia/Jakarta',
  }).format(new Date());
}

export function toIsoDateString(value) {
  if (!value) return '';
  if (typeof value === 'string') return value.slice(0, 10);
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    return new Intl.DateTimeFormat('en-CA', {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      timeZone: 'Asia/Jakarta',
    }).format(value);
  }
  return String(value).slice(0, 10);
}
