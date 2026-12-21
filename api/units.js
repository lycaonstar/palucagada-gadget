import { query, withTransaction } from '../server/db.js';
import { getServerCache, invalidateServerCache, setServerCache } from '../server/cache.js';
import {
  checkRateLimit,
  getClientIp,
  getQuery,
  getTodayDateWIB,
  readJsonBody,
  recordRateLimitFailure,
  requireAuth,
  sanitizeUnitForRole,
  sendJson,
  toIsoDateString,
} from '../server/http.js';

const MAX_BATCH_SIZE = 200;
const IMEI_GUESS_RATE_OPTS = {
  maxAttempts: 25,
  windowSeconds: 300,
  lockSeconds: 300,
};

const normalizeKode = (value) => String(value || '').trim().toUpperCase();
const cleanDigits = (value) => String(value || '').replace(/\D/g, '');

function isValidImei15(imei) {
  const clean = cleanDigits(imei);
  if (clean.length !== 15 || /^(\d)\1{14}$/.test(clean)) return false;
  let sum = 0;
  for (let i = 0; i < 15; i++) {
    let digit = Number(clean[i]);
    if (i % 2 === 1) {
      digit *= 2;
      if (digit > 9) digit -= 9;
    }
    sum += digit;
  }
  return sum % 10 === 0;
}

function parseIdList(rawIds) {
  if (!Array.isArray(rawIds)) return [];
  return Array.from(
    new Set(
      rawIds
        .map((v) => String(v ?? '').trim())
        .filter((v) => /^\d+$/.test(v))
    )
  ).slice(0, MAX_BATCH_SIZE);
}

export default async function handler(req, res) {
  const user = await requireAuth(req, res);
  if (!user) return;

  const isSupervisor = user.role === 'supervisor';

  if (req.method === 'GET') {
    const params = getQuery(req);
    const scope = String(params.get('scope') || '').trim().toLowerCase();
    const lookup = String(params.get('lookup') || '').trim().toLowerCase();

    try {
      if (scope === 'aktivitas') {
        const imeiDigits = cleanDigits(params.get('imei') || '').slice(0, 15);
        const statusParam = String(params.get('status') || '').trim().toLowerCase();
        const validStatus = ['dicetak', 'aktif', 'terjual', 'void'].includes(statusParam)
          ? statusParam
          : '';
        const rawLimit = parseInt(params.get('limit') || '300', 10);
        const limit = Number.isFinite(rawLimit) ? Math.min(1000, Math.max(50, rawLimit)) : 300;
        const rawOffset = parseInt(params.get('offset') || '0', 10);
        const offset = Number.isFinite(rawOffset) && rawOffset > 0 ? rawOffset : 0;

        const cacheable = offset === 0 && !imeiDigits && !validStatus;
        const cacheKey = `aktivitas:${isSupervisor ? 'spv' : 'staf'}:${limit}`;
        if (cacheable) {
          const cached = getServerCache(cacheKey);
          if (cached) return sendJson(res, 200, cached);
        }

        let unitPromise;
        if (!isSupervisor && imeiDigits.length > 0 && imeiDigits.length < 6) {
          unitPromise = Promise.resolve({ rows: [] });
        } else {
          const conditions = [];
          const queryValues = [];
          if (imeiDigits.length > 0) {
            queryValues.push(`%${imeiDigits}%`);
            conditions.push(`imei LIKE $${queryValues.length}`);
          }
          if (validStatus) {
            queryValues.push(validStatus);
            conditions.push(`status = $${queryValues.length}`);
          }
          const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
          queryValues.push(limit + 1, offset);
          unitPromise = query(
            `SELECT * FROM units ${whereClause} ORDER BY created_at DESC, id DESC LIMIT $${queryValues.length - 1} OFFSET $${queryValues.length}`,
            queryValues
          );
        }

        const countsPromise =
          offset === 0
            ? query('SELECT status, COUNT(*)::int AS total FROM units GROUP BY status')
            : Promise.resolve({ rows: [] });
        const inboundPromise =
          offset === 0
            ? query('SELECT * FROM inbound_logs ORDER BY created_at DESC, id DESC LIMIT 100')
            : Promise.resolve({ rows: [] });

        const [unitRes, countsRes, inboundRes] = await Promise.all([
          unitPromise,
          countsPromise,
          inboundPromise,
        ]);

        const hasMoreUnits = unitRes.rows.length > limit;
        const pageRows = hasMoreUnits ? unitRes.rows.slice(0, limit) : unitRes.rows;

        const inboundLogs = inboundRes.rows.map((l) => ({
          ...l,
          tanggal: toIsoDateString(l.tanggal),
        }));

        const payload = {
          units: pageRows.map((u) => sanitizeUnitForRole(u, isSupervisor)),
          inboundLogs,
          hasMoreUnits,
        };

        if (offset === 0) {
          const statusCounts = { aktif: 0, terjual: 0, dicetak: 0, void: 0, total: 0 };
          for (const row of countsRes.rows) {
            const key = String(row?.status || '').trim().toLowerCase();
            const total = Number(row?.total || 0);
            if (Object.prototype.hasOwnProperty.call(statusCounts, key)) {
              statusCounts[key] = Number.isFinite(total) ? total : 0;
              statusCounts.total += statusCounts[key];
            }
          }
          payload.statusCounts = statusCounts;
        }

        if (cacheable) {
          setServerCache(cacheKey, payload, 20000);
        }

        return sendJson(res, 200, payload);
      }

      if (scope === 'so') {
        const soCacheKey = `so_scope:${isSupervisor ? 'spv' : 'staf'}`;
        const cachedSo = getServerCache(soCacheKey);
        if (cachedSo) return sendJson(res, 200, cachedSo);

        const today = getTodayDateWIB();
        const [activeRes, printedRes, soTodayRes] = await Promise.all([
          query(
            "SELECT id, kode, type, garansi, warna, ex, bh, imei, status, created_at FROM units WHERE status = 'aktif' ORDER BY created_at DESC, id DESC"
          ),
          query(
            "SELECT COUNT(*)::int AS total FROM units WHERE status = 'dicetak'"
          ),
          query(
            'SELECT ditemukan_units FROM so_sessions WHERE tanggal = $1 ORDER BY created_at DESC',
            [today]
          ),
        ]);

        const doneSet = new Set();
        for (const session of soTodayRes.rows) {
          if (Array.isArray(session.ditemukan_units)) {
            for (const u of session.ditemukan_units) {
              const kode = normalizeKode(u?.kode);
              if (kode) doneSet.add(kode);
            }
          }
        }

        const remainingActive = [];
        let alreadySoCount = 0;
        for (const unit of activeRes.rows) {
          if (doneSet.has(normalizeKode(unit.kode))) {
            alreadySoCount += 1;
          } else {
            remainingActive.push(sanitizeUnitForRole(unit, isSupervisor));
          }
        }

        const soPayload = {
          today,
          remainingUnits: remainingActive,
          printedCount: Number(printedRes.rows[0]?.total || 0),
          alreadySoCount,
        };
        setServerCache(soCacheKey, soPayload, 15000);

        return sendJson(res, 200, soPayload);
      }

      if (lookup === 'imei') {
        const qDigits = cleanDigits(params.get('q') || '').slice(0, 15);
        if (qDigits.length < 6) {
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

        const last6 = qDigits.slice(-6);
        const { rows } = await query(
          'SELECT * FROM units WHERE imei LIKE $1 ORDER BY created_at DESC, id DESC',
          [`%${last6}`]
        );
        if (rows.length === 0) {
          await recordRateLimitFailure(rateKey, IMEI_GUESS_RATE_OPTS);
        }
        return sendJson(res, 200, { rows });
      }

      if (lookup === 'qr') {
        const kode = normalizeKode(params.get('kode') || '').slice(0, 40);
        if (!kode) {
          return sendJson(res, 200, { rows: [] });
        }
        const { rows } = await query(
          'SELECT * FROM units WHERE kode = $1 LIMIT 2',
          [kode]
        );
        return sendJson(res, 200, { rows });
      }

      const kodesParam = String(params.get('kodes') || '').trim();
      if (kodesParam) {
        const kodes = Array.from(
          new Set(kodesParam.split(',').map(normalizeKode).filter(Boolean))
        ).slice(0, MAX_BATCH_SIZE);
        if (kodes.length === 0) {
          return sendJson(res, 200, { rows: [] });
        }
        const statusFilter = String(params.get('status') || '').trim().toLowerCase();
        if (statusFilter && ['dicetak', 'aktif', 'terjual', 'void'].includes(statusFilter)) {
          const { rows } = await query(
            'SELECT * FROM units WHERE kode = ANY($1::text[]) AND status = $2',
            [kodes, statusFilter]
          );
          return sendJson(res, 200, {
            rows: rows.map((u) => sanitizeUnitForRole(u, isSupervisor)),
          });
        }
        const { rows } = await query(
          'SELECT * FROM units WHERE kode = ANY($1::text[])',
          [kodes]
        );
        return sendJson(res, 200, {
          rows: rows.map((u) => sanitizeUnitForRole(u, isSupervisor)),
        });
      }

      const idsParam = String(params.get('ids') || '').trim();
      if (idsParam) {
        const ids = parseIdList(idsParam.split(','));
        if (ids.length === 0) {
          return sendJson(res, 200, { rows: [] });
        }
        const { rows } = await query(
          'SELECT * FROM units WHERE id = ANY($1::bigint[])',
          [ids]
        );
        // Tutup celah enumerasi ?ids=1,2,3... oleh Karyawan
        return sendJson(res, 200, {
          rows: rows.map((u) => sanitizeUnitForRole(u, isSupervisor)),
        });
      }

      return sendJson(res, 400, { error: 'Parameter query units tidak valid.' });
    } catch (err) {
      return sendJson(res, 500, { error: err?.message || 'Gagal mengambil data unit.' });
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

  const action = String(body?.action || '').trim().toLowerCase();

  try {
    if (action === 'check_duplicates') {
      const imeis = Array.isArray(body?.imeis)
        ? Array.from(new Set(body.imeis.map(cleanDigits).filter(Boolean))).slice(0, MAX_BATCH_SIZE)
        : [];
      const kodes = Array.isArray(body?.kodes)
        ? Array.from(new Set(body.kodes.map(normalizeKode).filter(Boolean))).slice(0, MAX_BATCH_SIZE)
        : [];

      const [dupImeiRes, dupKodeRes] = await Promise.all([
        imeis.length > 0
          ? query(
              "SELECT kode, imei FROM units WHERE imei = ANY($1::text[]) AND status IN ('dicetak', 'aktif') LIMIT 1",
              [imeis]
            )
          : Promise.resolve({ rows: [] }),
        kodes.length > 0
          ? query('SELECT kode FROM units WHERE kode = ANY($1::text[]) LIMIT 1', [kodes])
          : Promise.resolve({ rows: [] }),
      ]);

      return sendJson(res, 200, {
        duplicateImei: dupImeiRes.rows[0] || null,
        duplicateKode: dupKodeRes.rows[0] || null,
      });
    }

    if (action === 'create') {
      const rawUnits = Array.isArray(body?.units) ? body.units : [];
      if (rawUnits.length === 0) {
        return sendJson(res, 400, { error: 'Tambahkan minimal 1 unit untuk disimpan.' });
      }
      if (rawUnits.length > MAX_BATCH_SIZE) {
        return sendJson(res, 400, {
          error: `Maksimal ${MAX_BATCH_SIZE} unit per sekali simpan.`,
        });
      }

      const seenKodes = new Set();
      const seenImeis = new Set();
      const sanitizedUnits = [];

      for (const u of rawUnits) {
        const type = String(u?.type || '').trim();
        const garansi = String(u?.garansi || '').trim();
        const warna = String(u?.warna || '').trim();
        const ex = String(u?.ex || '').trim();
        const bh = parseInt(u?.bh, 10);
        const imei = cleanDigits(u?.imei || '');
        const kode = normalizeKode(u?.kode || '');

        if (!type || !garansi || !warna || !ex || !kode) {
          return sendJson(res, 400, { error: 'Lengkapi semua 7 data unit terlebih dahulu.' });
        }
        if (
          kode.length > 40 ||
          type.length > 80 ||
          garansi.length > 80 ||
          warna.length > 60 ||
          ex.length > 30
        ) {
          return sendJson(res, 400, { error: 'Panjang teks input melebihi batas yang diizinkan.' });
        }
        if (Number.isNaN(bh) || bh < 1 || bh > 100) {
          return sendJson(res, 400, { error: 'Battery Health (BH) harus angka antara 1 - 100%.' });
        }
        if (!isValidImei15(imei)) {
          return sendJson(res, 400, {
            error: `IMEI untuk ${kode} wajib 15 digit angka valid (lolos cek Luhn).`,
          });
        }
        if (seenKodes.has(kode) || seenImeis.has(imei)) {
          return sendJson(res, 400, { error: `Terdapat duplikat KODE/IMEI di antrean (${kode}).` });
        }
        seenKodes.add(kode);
        seenImeis.add(imei);

        sanitizedUnits.push({ type, garansi, warna, ex, bh, imei, kode });
      }

      const result = await withTransaction(async (client) => {
        const imeis = sanitizedUnits.map((u) => u.imei);
        const kodes = sanitizedUnits.map((u) => u.kode);

        const dupImei = await client.query(
          "SELECT kode, imei FROM units WHERE imei = ANY($1::text[]) AND status IN ('dicetak', 'aktif') LIMIT 1",
          [imeis]
        );
        if (dupImei.rows[0]) {
          const dup = dupImei.rows[0];
          const err = new Error(
            `IMEI ${dup.imei} sudah terdaftar di stok aktif/dicetak (${dup.kode}).`
          );
          err.statusCode = 409;
          throw err;
        }

        const dupKode = await client.query(
          'SELECT kode FROM units WHERE kode = ANY($1::text[]) LIMIT 1',
          [kodes]
        );
        if (dupKode.rows[0]) {
          const err = new Error(`KODE UNIK ${dupKode.rows[0].kode} sudah dipakai unit lain.`);
          err.statusCode = 409;
          throw err;
        }

        const values = [];
        const placeholders = sanitizedUnits.map((u, idx) => {
          const base = idx * 8;
          values.push(u.kode, u.type, u.garansi, u.warna, u.ex, u.bh, u.imei, user.nama);
          return `($${base + 1}, $${base + 2}, $${base + 3}, $${base + 4}, $${base + 5}, $${base + 6}, $${base + 7}, 'dicetak', $${base + 8})`;
        });
        const { rows: inserted } = await client.query(
          `INSERT INTO units (kode, type, garansi, warna, ex, bh, imei, status, created_by)
           VALUES ${placeholders.join(', ')}
           RETURNING *`,
          values
        );
        return inserted;
      });

      invalidateServerCache(['stats', 'aktivitas:', 'so_scope:', 'spv_notif']);
      return sendJson(res, 201, { units: result });
    }

    if (action === 'masuk') {
      const unitIds = parseIdList(body?.unitIds);
      if (unitIds.length === 0) {
        return sendJson(res, 400, { error: 'Daftar unit kosong.' });
      }
      // Paksa petugas & tanggal dari sesi server (anti-spoofing)
      const petugas = user.nama;
      const tanggal = getTodayDateWIB();

      await withTransaction(async (client) => {
        const { rows } = await client.query(
          'SELECT id, kode, status FROM units WHERE id = ANY($1::bigint[]) FOR UPDATE',
          [unitIds]
        );

        const rowMap = new Map(rows.map((r) => [String(r.id), r]));
        const invalid = [];

        for (const id of unitIds) {
          const found = rowMap.get(String(id));
          if (!found || found.status !== 'dicetak') {
            invalid.push(found ? found.kode : `#${id}`);
          }
        }

        if (invalid.length > 0) {
          const err = new Error(
            `Beberapa unit (${invalid.join(', ')}) sudah diproses/berubah status.`
          );
          err.statusCode = 409;
          throw err;
        }

        await client.query(
          "UPDATE units SET status = 'aktif', masuk_by = $2, updated_at = NOW() WHERE id = ANY($1::bigint[])",
          [unitIds, petugas]
        );

        await client.query(
          'INSERT INTO inbound_logs (tanggal, petugas, unit_ids, jumlah) VALUES ($1, $2, $3::bigint[], $4)',
          [tanggal, petugas, unitIds, unitIds.length]
        );
      });

      invalidateServerCache(['stats', 'aktivitas:', 'so_scope:', 'spv_notif']);
      return sendJson(res, 200, { ok: true, count: unitIds.length });
    }

    if (action === 'terjual') {
      const unitIds = parseIdList(body?.unitIds);
      if (unitIds.length === 0) {
        return sendJson(res, 400, { error: 'Daftar unit kosong.' });
      }

      await withTransaction(async (client) => {
        const { rows } = await client.query(
          'SELECT id, kode, status FROM units WHERE id = ANY($1::bigint[]) FOR UPDATE',
          [unitIds]
        );

        const rowMap = new Map(rows.map((r) => [String(r.id), r]));
        const invalid = [];

        for (const id of unitIds) {
          const found = rowMap.get(String(id));
          if (!found || found.status !== 'aktif') {
            invalid.push(found ? found.kode : `#${id}`);
          }
        }

        if (invalid.length > 0) {
          const err = new Error(
            `Beberapa unit (${invalid.join(', ')}) sudah terjual/berubah status.`
          );
          err.statusCode = 409;
          throw err;
        }

        await client.query(
          "UPDATE units SET status = 'terjual', terjual_by = $2, terjual_at = NOW(), updated_at = NOW() WHERE id = ANY($1::bigint[])",
          [unitIds, user.nama]
        );
      });

      invalidateServerCache(['stats', 'aktivitas:', 'so_scope:', 'spv_notif']);
      return sendJson(res, 200, { ok: true, count: unitIds.length });
    }

    return sendJson(res, 400, { error: 'Aksi units tidak dikenal.' });
  } catch (err) {
    if (err?.code === '23505') {
      return sendJson(res, 409, {
        error: 'KODE UNIK atau IMEI sudah terdaftar di database. Cek kembali antrean.',
      });
    }
    return sendJson(res, err?.statusCode || 500, {
      error: err?.message || 'Gagal memproses permintaan units.',
    });
  }
}
