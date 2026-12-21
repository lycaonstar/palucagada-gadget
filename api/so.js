import { query } from '../server/db.js';
import { getServerCache, invalidateServerCache, setServerCache } from '../server/cache.js';
import {
  checkRateLimit,
  getClientIp,
  getQuery,
  getTodayDateWIB,
  readJsonBody,
  recordRateLimitFailure,
  requireAuth,
  sanitizeSoSessionForRole,
  sendJson,
  toIsoDateString,
} from '../server/http.js';

const IMEI_GUESS_RATE_OPTS = {
  maxAttempts: 25,
  windowSeconds: 300,
  lockSeconds: 300,
};

const normalizeKode = (value) => String(value || '').trim().toUpperCase();
const cleanDigits = (value) => String(value || '').replace(/\D/g, '');

function unitMatchesImei(unitList, imeiDigits) {
  if (!Array.isArray(unitList)) return false;
  return unitList.some((u) => String(u?.imei || '').includes(imeiDigits));
}

function parseIdList(rawIds) {
  if (!Array.isArray(rawIds)) return [];
  return Array.from(
    new Set(
      rawIds
        .map((v) => String(v ?? '').trim())
        .filter((v) => /^\d+$/.test(v))
    )
  ).slice(0, 500);
}

function sanitizeScanLogEntries(entries, isSupervisor) {
  if (!Array.isArray(entries)) return [];
  return entries.slice(0, 50).map((entry) => {
    if (!entry || typeof entry !== 'object') return { label: '-', time: '-' };
    const clean = {
      time: String(entry.time || '-').slice(0, 12),
    };
    if (entry.label !== undefined) {
      clean.label = String(entry.label || '-').slice(0, 60);
    }
    if (entry.type !== undefined) {
      clean.type = String(entry.type || '-').slice(0, 80);
    }
    if (isSupervisor && entry.kode !== undefined) {
      clean.kode = String(entry.kode || '').slice(0, 40);
    }
    return clean;
  });
}

async function getTodayDoneKodeSet(today) {
  const { rows } = await query(
    'SELECT ditemukan_units FROM so_sessions WHERE tanggal = $1 ORDER BY created_at DESC',
    [today]
  );
  const doneSet = new Set();
  for (const session of rows) {
    if (Array.isArray(session.ditemukan_units)) {
      for (const u of session.ditemukan_units) {
        const kode = normalizeKode(u?.kode);
        if (kode) doneSet.add(kode);
      }
    }
  }
  return doneSet;
}

export default async function handler(req, res) {
  const user = await requireAuth(req, res);
  if (!user) return;

  const isSupervisor = user.role === 'supervisor';

  if (req.method === 'GET') {
    const params = getQuery(req);
    const scope = String(params.get('scope') || '').trim().toLowerCase();

    try {
      if (scope === 'today') {
        const today = getTodayDateWIB();
        const doneSet = await getTodayDoneKodeSet(today);
        return sendJson(res, 200, {
          doneKodes: isSupervisor ? Array.from(doneSet) : [],
          doneCount: doneSet.size,
        });
      }

      const imeiDigits = cleanDigits(params.get('imei') || '').slice(0, 15);
      const rawLimit = parseInt(params.get('limit') || '60', 10);
      const limit = Number.isFinite(rawLimit) ? Math.min(200, Math.max(20, rawLimit)) : 60;
      const rawOffset = parseInt(params.get('offset') || '0', 10);
      const offset = Number.isFinite(rawOffset) && rawOffset > 0 ? rawOffset : 0;

      const cacheable = offset === 0 && !imeiDigits;
      const cacheKey = `so_list:${isSupervisor ? 'spv' : 'staf'}:${limit}`;
      if (cacheable) {
        const cached = getServerCache(cacheKey);
        if (cached) return sendJson(res, 200, cached);
      }

      if (!isSupervisor && imeiDigits.length > 0 && imeiDigits.length < 6) {
        return sendJson(res, 200, { sessions: [], hasMoreSessions: false });
      }

      const fetchLimit = imeiDigits ? 200 : limit + 1;
      const { rows } = await query(
        'SELECT * FROM so_sessions ORDER BY created_at DESC, id DESC LIMIT $1 OFFSET $2',
        [fetchLimit, imeiDigits ? 0 : offset]
      );

      let hasMoreSessions = false;
      let pageRows = rows;
      if (!imeiDigits && rows.length > limit) {
        hasMoreSessions = true;
        pageRows = rows.slice(0, limit);
      }

      let sessions = pageRows.map((row) => ({
        ...row,
        tanggal: toIsoDateString(row.tanggal),
      }));

      if (imeiDigits.length > 0) {
        sessions = sessions.filter(
          (so) =>
            unitMatchesImei(so.ditemukan_units, imeiDigits) ||
            unitMatchesImei(so.tidak_ditemukan_units, imeiDigits)
        );
      }

      const payload = {
        sessions: sessions.map((so) => sanitizeSoSessionForRole(so, isSupervisor)),
        hasMoreSessions,
      };
      if (cacheable) {
        setServerCache(cacheKey, payload, 25000);
      }

      return sendJson(res, 200, payload);
    } catch (err) {
      return sendJson(res, 500, { error: err?.message || 'Gagal memuat laporan SO.' });
    }
  }

  if (req.method !== 'POST') {
    return sendJson(res, 405, { error: 'Method tidak didukung.' });
  }

  let body = {};
  try {
    body = await readJsonBody(req);
  } catch (err) {
    return sendJson(res, err?.statusCode || 400, {
      error: err?.message || 'Payload tidak valid.',
    });
  }

  const action = String(body?.action || 'finish').trim().toLowerCase();

  try {
    // Verifikasi scan fisik di sisi server (anti-cheat Stock Opname)
    if (action === 'verify_scan') {
      const isManual = Boolean(body?.isManual);
      const rawValue = String(body?.rawValue || '').trim();
      const today = getTodayDateWIB();
      const doneSet = await getTodayDoneKodeSet(today);

      if (isManual) {
        const digits = cleanDigits(rawValue).slice(0, 15);
        if (digits.length < 6) {
          return sendJson(res, 400, { error: 'Masukkan minimal 6 digit terakhir IMEI.' });
        }

        const ip = getClientIp(req);
        const rateKey = `imei_guess:${user.id}:${ip}`;
        const limitState = await checkRateLimit(rateKey, IMEI_GUESS_RATE_OPTS);
        if (!limitState.allowed) {
          res.setHeader('Retry-After', String(limitState.retryAfterSeconds));
          return sendJson(res, 429, {
            error: 'Terlalu banyak percobaan IMEI salah. Tunggu sebentar lalu coba lagi.',
          });
        }

        const last6 = digits.slice(-6);
        const { rows } = await query(
          "SELECT id, kode, type, warna, ex, bh, garansi, imei, status FROM units WHERE status = 'aktif' AND imei LIKE $1 ORDER BY created_at DESC",
          [`%${last6}`]
        );

        if (rows.length === 0) {
          await recordRateLimitFailure(rateKey, IMEI_GUESS_RATE_OPTS);
          return sendJson(res, 200, { status: 'unknown' });
        }

        const remainingMatches = rows.filter((u) => !doneSet.has(normalizeKode(u.kode)));
        if (remainingMatches.length === 0) {
          const first = rows[0];
          return sendJson(res, 200, {
            status: 'already_done',
            type: first.type,
            ...(isSupervisor ? { kode: first.kode } : {}),
          });
        }
        if (remainingMatches.length > 1) {
          return sendJson(res, 409, {
            error: `Ada ${remainingMatches.length} unit AKTIF dengan akhiran ${last6}. Scan stiker QR unit atau hubungi Supervisor.`,
          });
        }

        const unit = remainingMatches[0];
        const maskedImei = `•••••••••${String(unit.imei || '').slice(-6)}`;
        return sendJson(res, 200, {
          status: 'ok',
          unit: {
            id: unit.id,
            kode: unit.kode,
            type: unit.type,
            warna: unit.warna,
            ex: unit.ex,
            bh: unit.bh,
            garansi: unit.garansi,
            imei: isSupervisor ? unit.imei : maskedImei,
          },
        });
      }

      // Scan QR code
      const kode = normalizeKode(rawValue).slice(0, 40);
      if (!kode) {
        return sendJson(res, 200, { status: 'unknown' });
      }

      const { rows } = await query(
        'SELECT id, kode, type, warna, ex, bh, garansi, imei, status FROM units WHERE kode = $1 LIMIT 1',
        [kode]
      );
      const unit = rows[0];
      if (!unit || unit.status !== 'aktif') {
        return sendJson(res, 200, { status: 'unknown' });
      }

      if (doneSet.has(normalizeKode(unit.kode))) {
        return sendJson(res, 200, {
          status: 'already_done',
          kode: unit.kode,
          type: unit.type,
        });
      }

      const maskedImei = `•••••••••${String(unit.imei || '').slice(-6)}`;
      return sendJson(res, 200, {
        status: 'ok',
        unit: {
          id: unit.id,
          kode: unit.kode,
          type: unit.type,
          warna: unit.warna,
          ex: unit.ex,
          bh: unit.bh,
          garansi: unit.garansi,
          imei: isSupervisor ? unit.imei : maskedImei,
        },
      });
    }

    if (action === 'finish') {
      // Server menghitung kebenaran penuh langsung dari PostgreSQL (anti manipulasi klien)
      const tanggal = getTodayDateWIB();
      const petugas = user.nama;
      const foundIdSet = new Set(parseIdList(body?.foundUnitIds));

      if (foundIdSet.size === 0) {
        return sendJson(res, 400, { error: 'Scan minimal 1 unit sebelum menyelesaikan sesi SO.' });
      }

      const [activeRes, doneSet] = await Promise.all([
        query(
          "SELECT id, kode, type, garansi, warna, ex, bh, imei, status FROM units WHERE status = 'aktif' ORDER BY created_at DESC, id DESC"
        ),
        getTodayDoneKodeSet(tanggal),
      ]);

      const validTargets = activeRes.rows.filter((u) => !doneSet.has(normalizeKode(u.kode)));
      const ditemukanUnits = validTargets.filter((u) => foundIdSet.has(String(u.id)));
      const tidakDitemukanUnits = validTargets.filter((u) => !foundIdSet.has(String(u.id)));

      if (ditemukanUnits.length === 0) {
        return sendJson(res, 409, {
          error: 'Unit yang di-scan sudah selesai SO atau terjual oleh petugas lain.',
        });
      }

      const dobelScans = sanitizeScanLogEntries(body?.dobel_scans, isSupervisor);
      const tidakDikenalScans = sanitizeScanLogEntries(body?.tidak_dikenal_scans, isSupervisor);

      const compactUnit = (u) => ({
        id: u.id,
        kode: u.kode,
        type: u.type,
        warna: u.warna,
        ex: u.ex,
        bh: u.bh,
        garansi: u.garansi,
        imei: u.imei,
      });

      const { rows } = await query(
        `INSERT INTO so_sessions (
           tanggal, petugas, total_aktif, ditemukan_count, tidak_ditemukan_count,
           ditemukan_units, tidak_ditemukan_units, dobel_scans, tidak_dikenal_scans
         )
         VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7::jsonb, $8::jsonb, $9::jsonb)
         RETURNING *`,
        [
          tanggal,
          petugas,
          validTargets.length,
          ditemukanUnits.length,
          tidakDitemukanUnits.length,
          JSON.stringify(ditemukanUnits.map(compactUnit)),
          JSON.stringify(tidakDitemukanUnits.map(compactUnit)),
          JSON.stringify(dobelScans),
          JSON.stringify(tidakDikenalScans),
        ]
      );

      invalidateServerCache(['so_list:', 'so_scope:', 'aktivitas:', 'spv_notif']);

      const saved = {
        ...rows[0],
        tanggal: toIsoDateString(rows[0].tanggal),
      };

      return sendJson(res, 201, {
        session: sanitizeSoSessionForRole(saved, isSupervisor),
      });
    }

    return sendJson(res, 400, { error: 'Aksi SO tidak dikenal.' });
  } catch (err) {
    return sendJson(res, err?.statusCode || 500, {
      error: err?.message || 'Gagal memproses permintaan SO.',
    });
  }
}
