import crypto from 'node:crypto';
import { query, withTransaction } from '../server/db.js';
import { getServerCache, invalidateServerCache, setServerCache } from '../server/cache.js';
import {
  decryptOtp,
  encryptOtp,
  hashPassword,
  normalizeLoginEmail,
} from '../server/auth.js';
import {
  getQuery,
  invalidateUserAuthCache,
  readJsonBody,
  requireSupervisor,
  sendJson,
} from '../server/http.js';

const VALID_STATUSES = new Set(['dicetak', 'aktif', 'terjual', 'void']);
const VALID_ROLES = new Set(['karyawan', 'supervisor']);
const cleanDigits = (value) => String(value || '').replace(/\D/g, '');

export default async function handler(req, res) {
  const user = await requireSupervisor(req, res);
  if (!user) return;

  if (req.method === 'GET') {
    const params = getQuery(req);
    const scope = String(params.get('scope') || '').trim().toLowerCase();

    try {
      if (scope === 'notif_badge') {
        const cached = getServerCache('spv_notif_badge');
        if (cached) return sendJson(res, 200, cached);

        const [pendingRes, latestRes] = await Promise.all([
          query("SELECT COUNT(*)::int AS total FROM account_change_requests WHERE status = 'pending'"),
          query(`
            SELECT GREATEST(
              COALESCE((SELECT MAX(updated_at) FROM units), 'epoch'::timestamptz),
              COALESCE((SELECT MAX(created_at) FROM inbound_logs), 'epoch'::timestamptz),
              COALESCE((SELECT MAX(created_at) FROM so_sessions), 'epoch'::timestamptz),
              COALESCE((SELECT MAX(created_at) FROM supervisor_audit_logs), 'epoch'::timestamptz),
              COALESCE((SELECT MAX(created_at) FROM account_change_requests), 'epoch'::timestamptz)
            ) AS latest_at
          `),
        ]);

        const latestRaw = latestRes.rows[0]?.latest_at;
        const payload = {
          pendingOtpCount: Number(pendingRes.rows[0]?.total || 0),
          latestActivityAt: latestRaw ? new Date(latestRaw).toISOString() : null,
        };
        setServerCache('spv_notif_badge', payload, 20000);
        return sendJson(res, 200, payload);
      }

      if (scope === 'notifications') {
        const cached = getServerCache('spv_notif_full');
        if (cached) return sendJson(res, 200, cached);

        const [reqRes, auditRes, inboundRes, soRes, cetakRes, terjualRes] = await Promise.all([
          query(`
            SELECT r.id, r.user_id, u.nama AS user_nama, r.current_email, r.requested_email,
                   (r.pending_password_hash IS NOT NULL) AS has_password_change,
                   r.catatan, r.status, r.otp_cipher, r.otp_attempts, r.otp_expires_at,
                   r.reviewed_by, r.reviewed_at, r.completed_at, r.created_at
            FROM account_change_requests r
            LEFT JOIN users u ON u.id = r.user_id
            ORDER BY r.created_at DESC
            LIMIT 30
          `),
          query('SELECT id, kode, unit_type, imei, aksi, detail_perubahan, catatan, petugas, created_at FROM supervisor_audit_logs ORDER BY created_at DESC LIMIT 30'),
          query('SELECT id, tanggal, petugas, jumlah, created_at FROM inbound_logs ORDER BY created_at DESC LIMIT 20'),
          query('SELECT id, tanggal, petugas, total_aktif, ditemukan_count, tidak_ditemukan_count, created_at FROM so_sessions ORDER BY created_at DESC LIMIT 20'),
          query('SELECT id, kode, type, warna, created_by, created_at FROM units ORDER BY created_at DESC LIMIT 25'),
          query("SELECT id, kode, type, warna, terjual_by, terjual_at FROM units WHERE status = 'terjual' AND terjual_at IS NOT NULL ORDER BY terjual_at DESC LIMIT 25"),
        ]);

        const nowMs = Date.now();
        let pendingOtpCount = 0;
        const requests = reqRes.rows.map((r) => {
          if (r.status === 'pending') pendingOtpCount += 1;
          const expiresMs = r.otp_expires_at ? new Date(r.otp_expires_at).getTime() : 0;
          const isValidOtp = r.status === 'approved' && expiresMs > nowMs;
          const isExpiredOtp = r.status === 'approved' && !isValidOtp;
          return {
            id: String(r.id),
            user_id: String(r.user_id),
            user_nama: r.user_nama || r.current_email?.split('@')[0] || 'Karyawan',
            current_email: r.current_email,
            requested_email: r.requested_email || null,
            change_password: Boolean(r.has_password_change),
            catatan: r.catatan || null,
            status: r.status,
            otp_code: isValidOtp ? decryptOtp(r.otp_cipher) : null,
            isExpiredOtp,
            otp_attempts: Number(r.otp_attempts || 0),
            otp_expires_at: r.otp_expires_at || null,
            reviewed_by: r.reviewed_by || null,
            reviewed_at: r.reviewed_at || null,
            completed_at: r.completed_at || null,
            created_at: r.created_at,
          };
        });

        const feed = [];

        for (const r of requests) {
          const what = [
            r.requested_email ? `ID baru: ${r.requested_email}` : '',
            r.change_password ? 'Ubah password' : '',
          ]
            .filter(Boolean)
            .join(' · ');
          feed.push({
            id: `req-${r.id}`,
            category: 'akun',
            title: `Permintaan Ubah Akun (${r.status.toUpperCase()})`,
            detail: `${r.user_nama} (${r.current_email}) · ${what || 'Perubahan akun'}`,
            actor: r.user_nama,
            created_at: r.completed_at || r.reviewed_at || r.created_at,
          });
        }

        for (const a of auditRes.rows) {
          feed.push({
            id: `audit-${a.id}`,
            category: a.aksi === 'KELOLA AKUN' ? 'akun' : 'audit',
            title: a.aksi,
            detail: `${a.unit_type || '-'} · ${a.detail_perubahan}${a.catatan ? ` · "${a.catatan}"` : ''}`,
            actor: a.petugas,
            created_at: a.created_at,
          });
        }

        for (const l of inboundRes.rows) {
          feed.push({
            id: `masuk-${l.id}`,
            category: 'masuk',
            title: 'Scan Barang Masuk',
            detail: `${Number(l.jumlah || 0)} unit diaktifkan ke stok`,
            actor: l.petugas,
            created_at: l.created_at,
          });
        }

        for (const s of soRes.rows) {
          feed.push({
            id: `so-${s.id}`,
            category: 'so',
            title: 'Laporan Stock Opname',
            detail: `Cocok ${s.ditemukan_count}/${s.total_aktif} · Selisih ${s.tidak_ditemukan_count}`,
            actor: s.petugas,
            created_at: s.created_at,
          });
        }

        for (const u of cetakRes.rows) {
          feed.push({
            id: `cetak-${u.id}`,
            category: 'cetak',
            title: 'Cetak QR Unit Baru',
            detail: `${u.kode} · ${u.type} (${u.warna})`,
            actor: u.created_by || '-',
            created_at: u.created_at,
          });
        }

        for (const u of terjualRes.rows) {
          feed.push({
            id: `terjual-${u.id}`,
            category: 'terjual',
            title: 'Unit Terjual',
            detail: `${u.kode} · ${u.type} (${u.warna})`,
            actor: u.terjual_by || 'Staf Toko',
            created_at: u.terjual_at,
          });
        }

        feed.sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
        const trimmedFeed = feed.slice(0, 80);
        const payload = {
          pendingOtpCount,
          requests,
          feed: trimmedFeed,
          latestActivityAt: trimmedFeed[0]?.created_at || null,
        };
        setServerCache('spv_notif_full', payload, 12000);
        return sendJson(res, 200, payload);
      }

      if (scope === 'users') {
        const { rows } = await query(
          `SELECT id, email, nama, role, active, created_at
           FROM users
           ORDER BY role DESC, active DESC, nama ASC`
        );
        return sendJson(res, 200, { users: rows });
      }

      if (scope === 'export_csv_dates') {
        const { rows } = await query(
          `SELECT tanggal, COUNT(DISTINCT id)::int AS total
           FROM (
             SELECT id, TO_CHAR((created_at AT TIME ZONE 'Asia/Jakarta')::date, 'YYYY-MM-DD') AS tanggal FROM units
             UNION
             SELECT id, TO_CHAR((updated_at AT TIME ZONE 'Asia/Jakarta')::date, 'YYYY-MM-DD') AS tanggal FROM units
             UNION
             SELECT id, TO_CHAR((terjual_at AT TIME ZONE 'Asia/Jakarta')::date, 'YYYY-MM-DD') AS tanggal FROM units WHERE terjual_at IS NOT NULL
           ) d
           GROUP BY tanggal
           ORDER BY tanggal DESC
           LIMIT 90`
        );
        return sendJson(res, 200, { dates: rows });
      }

      if (scope === 'export_csv') {
        const dateParam = String(params.get('date') || '').trim();
        if (dateParam) {
          if (!/^\d{4}-\d{2}-\d{2}$/.test(dateParam)) {
            return sendJson(res, 400, { error: 'Format tanggal tidak valid (gunakan YYYY-MM-DD).' });
          }
          const { rows } = await query(
            `SELECT kode, type, warna, garansi, ex, bh, imei, status, created_by, masuk_by, terjual_by, terjual_at, created_at, updated_at, catatan
             FROM units
             WHERE (created_at AT TIME ZONE 'Asia/Jakarta')::date = $1::date
                OR (updated_at AT TIME ZONE 'Asia/Jakarta')::date = $1::date
                OR (terjual_at IS NOT NULL AND (terjual_at AT TIME ZONE 'Asia/Jakarta')::date = $1::date)
             ORDER BY updated_at DESC, id DESC`,
            [dateParam]
          );
          return sendJson(res, 200, { rows, date: dateParam });
        }

        const { rows } = await query(
          `SELECT kode, type, warna, garansi, ex, bh, imei, status, created_by, masuk_by, terjual_by, terjual_at, created_at, updated_at, catatan
           FROM units
           ORDER BY created_at DESC, id DESC`
        );
        return sendJson(res, 200, { rows, date: null });
      }

      const rawLimit = parseInt(params.get('limit') || '150', 10);
      const limit = Number.isFinite(rawLimit) ? Math.min(500, Math.max(50, rawLimit)) : 150;
      const rawOffset = parseInt(params.get('offset') || '0', 10);
      const offset = Number.isFinite(rawOffset) && rawOffset > 0 ? rawOffset : 0;

      const cacheable = offset === 0;
      const cacheKey = `audit_logs:${limit}`;
      if (cacheable) {
        const cached = getServerCache(cacheKey);
        if (cached) return sendJson(res, 200, cached);
      }

      const { rows } = await query(
        'SELECT * FROM supervisor_audit_logs ORDER BY created_at DESC, id DESC LIMIT $1 OFFSET $2',
        [limit + 1, offset]
      );
      const hasMoreAudit = rows.length > limit;
      const payload = {
        auditLogs: hasMoreAudit ? rows.slice(0, limit) : rows,
        hasMoreAudit,
      };
      if (cacheable) setServerCache(cacheKey, payload, 25000);
      return sendJson(res, 200, payload);
    } catch (err) {
      return sendJson(res, 500, { error: err?.message || 'Gagal memuat data Supervisor.' });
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
  const petugas = user.nama;

  try {
    if (action === 'ubah_status') {
      const unitId = String(body?.unitId || '').trim();
      const newStatus = String(body?.newStatus || '').trim().toLowerCase();
      const catatan = String(body?.catatan || '').trim().slice(0, 240) || null;

      if (!/^\d+$/.test(unitId)) {
        return sendJson(res, 400, { error: 'ID unit tidak valid.' });
      }
      if (!VALID_STATUSES.has(newStatus)) {
        return sendJson(res, 400, { error: 'Status baru tidak valid.' });
      }
      if (newStatus === 'void' && !catatan) {
        return sendJson(res, 400, { error: 'Alasan Void wajib diisi.' });
      }

      const updated = await withTransaction(async (client) => {
        const { rows } = await client.query(
          'SELECT * FROM units WHERE id = $1 FOR UPDATE',
          [unitId]
        );
        const unit = rows[0];
        if (!unit) {
          const err = new Error('Unit tidak ditemukan.');
          err.statusCode = 404;
          throw err;
        }

        const oldStatus = String(unit.status || '').toUpperCase();
        const targetStatusUpper = newStatus.toUpperCase();
        const detail = `Status: ${oldStatus} → ${targetStatusUpper}`;
        const aksi = newStatus === 'void' ? 'VOID UNIT' : 'UBAH STATUS';

        const { rows: updatedRows } = await client.query(
          `UPDATE units
           SET status = $1,
               catatan = COALESCE($2, catatan),
               terjual_at = CASE WHEN $1 = 'terjual' THEN COALESCE(terjual_at, NOW()) ELSE terjual_at END,
               terjual_by = CASE WHEN $1 = 'terjual' THEN COALESCE(terjual_by, $4) ELSE terjual_by END,
               updated_at = NOW()
           WHERE id = $3
           RETURNING *`,
          [newStatus, catatan, unitId, petugas]
        );

        await client.query(
          `INSERT INTO supervisor_audit_logs
             (unit_id, kode, unit_type, imei, aksi, detail_perubahan, catatan, petugas)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
          [unit.id, unit.kode, unit.type, unit.imei, aksi, detail, catatan, petugas]
        );

        return updatedRows[0];
      });

      invalidateServerCache();
      return sendJson(res, 200, { unit: updated });
    }

    if (action === 'edit_unit') {
      const unitId = String(body?.unitId || '').trim();
      const type = String(body?.type || '').trim().slice(0, 80);
      const garansi = String(body?.garansi || '').trim().slice(0, 80);
      const warna = String(body?.warna || '').trim().slice(0, 60);
      const ex = String(body?.ex || '').trim().slice(0, 30);
      const bh = parseInt(body?.bh, 10);
      const imei = cleanDigits(body?.imei || '').slice(0, 15);
      const catatan = String(body?.catatan || '').trim().slice(0, 240);

      if (!/^\d+$/.test(unitId)) {
        return sendJson(res, 400, { error: 'ID unit tidak valid.' });
      }
      if (!catatan) {
        return sendJson(res, 400, { error: 'Alasan edit unit wajib diisi untuk jejak audit.' });
      }
      if (!type || !warna) {
        return sendJson(res, 400, { error: 'Type dan Warna unit wajib diisi.' });
      }
      if (imei.length < 6) {
        return sendJson(res, 400, { error: 'IMEI minimal 6 digit.' });
      }
      if (Number.isNaN(bh) || bh < 1 || bh > 100) {
        return sendJson(res, 400, { error: 'Battery Health (BH) harus antara 1 - 100%.' });
      }

      const updated = await withTransaction(async (client) => {
        const { rows } = await client.query(
          'SELECT * FROM units WHERE id = $1 FOR UPDATE',
          [unitId]
        );
        const unit = rows[0];
        if (!unit) {
          const err = new Error('Unit tidak ditemukan.');
          err.statusCode = 404;
          throw err;
        }

        const changes = [];
        if (unit.type !== type) changes.push(`Type: ${unit.type} → ${type}`);
        if (unit.warna !== warna) changes.push(`Warna: ${unit.warna} → ${warna}`);
        if ((unit.garansi || '') !== garansi) {
          changes.push(`Garansi: ${unit.garansi || '-'} → ${garansi || '-'}`);
        }
        if ((unit.ex || '') !== ex) changes.push(`EX: ${unit.ex || '-'} → ${ex || '-'}`);
        if (Number(unit.bh) !== bh) changes.push(`BH: ${unit.bh}% → ${bh}%`);
        if (unit.imei !== imei) changes.push(`IMEI: ${unit.imei} → ${imei}`);

        const detail =
          changes.length > 0 ? changes.join(' · ') : 'Koreksi data tanpa perubahan nilai';

        const { rows: updatedRows } = await client.query(
          `UPDATE units
           SET type = $1,
               garansi = $2,
               warna = $3,
               ex = $4,
               bh = $5,
               imei = $6,
               updated_at = NOW()
           WHERE id = $7
           RETURNING *`,
          [type, garansi, warna, ex, bh, imei, unitId]
        );

        await client.query(
          `INSERT INTO supervisor_audit_logs
             (unit_id, kode, unit_type, imei, aksi, detail_perubahan, catatan, petugas)
           VALUES ($1, $2, $3, $4, 'EDIT DATA UNIT', $5, $6, $7)`,
          [unit.id, unit.kode, type, imei, detail, catatan, petugas]
        );

        return updatedRows[0];
      });

      invalidateServerCache();
      return sendJson(res, 200, { unit: updated });
    }

    if (action === 'log_reprint') {
      const unitId = String(body?.unitId || '').trim();
      if (!/^\d+$/.test(unitId)) {
        return sendJson(res, 400, { error: 'ID unit tidak valid.' });
      }

      const { rows } = await query('SELECT * FROM units WHERE id = $1 LIMIT 1', [unitId]);
      const unit = rows[0];
      if (!unit) {
        return sendJson(res, 404, { error: 'Unit tidak ditemukan.' });
      }
      if (unit.status === 'void') {
        return sendJson(res, 400, { error: 'Unit berstatus VOID tidak dapat dicetak ulang.' });
      }

      await query(
        `INSERT INTO supervisor_audit_logs
           (unit_id, kode, unit_type, imei, aksi, detail_perubahan, catatan, petugas)
         VALUES ($1, $2, $3, $4, 'CETAK ULANG QR', $5, NULL, $6)`,
        [
          unit.id,
          unit.kode,
          unit.type,
          unit.imei,
          `Cetak ulang stiker QR (${unit.kode})`,
          petugas,
        ]
      );

      invalidateServerCache(['audit_logs:', 'spv_notif']);
      return sendJson(res, 200, { ok: true });
    }

    if (action === 'approve_account_request') {
      const requestId = String(body?.requestId || '').trim();
      if (!/^\d+$/.test(requestId)) {
        return sendJson(res, 400, { error: 'ID permintaan tidak valid.' });
      }

      const otpCode = String(crypto.randomInt(100000, 1000000));
      const otpHash = await hashPassword(otpCode);
      const otpCipher = encryptOtp(otpCode);

      const updated = await withTransaction(async (client) => {
        const { rows } = await client.query(
          `SELECT r.*, u.nama AS user_nama
           FROM account_change_requests r
           LEFT JOIN users u ON u.id = r.user_id
           WHERE r.id = $1 FOR UPDATE OF r`,
          [requestId]
        );
        const reqRow = rows[0];
        if (!reqRow || !['pending', 'approved'].includes(reqRow.status)) {
          const err = new Error('Permintaan sudah diproses atau dibatalkan.');
          err.statusCode = 400;
          throw err;
        }

        const { rows: upRows } = await client.query(
          `UPDATE account_change_requests
           SET status = 'approved',
               otp_hash = $1,
               otp_cipher = $2,
               otp_attempts = 0,
               otp_expires_at = NOW() + INTERVAL '10 minutes',
               reviewed_by = $3,
               reviewed_at = NOW()
           WHERE id = $4
           RETURNING id, otp_expires_at`,
          [otpHash, otpCipher, petugas, requestId]
        );

        await client.query(
          `INSERT INTO supervisor_audit_logs
             (unit_id, kode, unit_type, imei, aksi, detail_perubahan, catatan, petugas)
           VALUES (NULL, NULL, $1, NULL, 'KELOLA AKUN', $2, $3, $4)`,
          [
            reqRow.user_nama || reqRow.current_email,
            `Setujui & terbitkan OTP ubah akun: ${reqRow.current_email}`,
            reqRow.catatan || null,
            petugas,
          ]
        );

        return upRows[0];
      });

      invalidateServerCache(['audit_logs:', 'spv_notif']);
      return sendJson(res, 200, {
        ok: true,
        otpCode,
        otpExpiresAt: updated.otp_expires_at,
      });
    }

    if (action === 'reject_account_request') {
      const requestId = String(body?.requestId || '').trim();
      const catatan = String(body?.catatan || '').trim().slice(0, 200) || null;
      if (!/^\d+$/.test(requestId)) {
        return sendJson(res, 400, { error: 'ID permintaan tidak valid.' });
      }

      await withTransaction(async (client) => {
        const { rows } = await client.query(
          `SELECT r.*, u.nama AS user_nama
           FROM account_change_requests r
           LEFT JOIN users u ON u.id = r.user_id
           WHERE r.id = $1 FOR UPDATE OF r`,
          [requestId]
        );
        const reqRow = rows[0];
        if (!reqRow || !['pending', 'approved'].includes(reqRow.status)) {
          const err = new Error('Permintaan sudah diproses atau dibatalkan.');
          err.statusCode = 400;
          throw err;
        }

        await client.query(
          `UPDATE account_change_requests
           SET status = 'rejected',
               otp_hash = NULL,
               otp_cipher = NULL,
               pending_password_hash = NULL,
               reviewed_by = $1,
               reviewed_at = NOW()
           WHERE id = $2`,
          [petugas, requestId]
        );

        await client.query(
          `INSERT INTO supervisor_audit_logs
             (unit_id, kode, unit_type, imei, aksi, detail_perubahan, catatan, petugas)
           VALUES (NULL, NULL, $1, NULL, 'KELOLA AKUN', $2, $3, $4)`,
          [
            reqRow.user_nama || reqRow.current_email,
            `Tolak permintaan ubah akun: ${reqRow.current_email}`,
            catatan || reqRow.catatan || null,
            petugas,
          ]
        );
      });

      invalidateServerCache(['audit_logs:', 'spv_notif']);
      return sendJson(res, 200, { ok: true });
    }

    if (action === 'create_user') {
      const { email, error: emailErr } = normalizeLoginEmail(body?.loginId);
      const nama = String(body?.nama || '').trim().slice(0, 60);
      const role = String(body?.role || 'karyawan').trim().toLowerCase();
      const password = String(body?.password || '');

      if (emailErr) return sendJson(res, 400, { error: emailErr });
      if (nama.length < 2) {
        return sendJson(res, 400, { error: 'Nama lengkap minimal 2 karakter.' });
      }
      if (!VALID_ROLES.has(role)) {
        return sendJson(res, 400, { error: 'Role tidak valid.' });
      }
      if (password.length < 6 || password.length > 100) {
        return sendJson(res, 400, { error: 'Password awal harus antara 6 - 100 karakter.' });
      }

      const created = await withTransaction(async (client) => {
        const passwordHash = await hashPassword(password);
        const { rows } = await client.query(
          `INSERT INTO users (email, nama, role, password_hash, active, token_version)
           VALUES ($1, $2, $3, $4, TRUE, 1)
           RETURNING id, email, nama, role, active, created_at`,
          [email, nama, role, passwordHash]
        );

        await client.query(
          `INSERT INTO supervisor_audit_logs
             (unit_id, kode, unit_type, imei, aksi, detail_perubahan, catatan, petugas)
           VALUES (NULL, NULL, $1, NULL, 'KELOLA AKUN', $2, NULL, $3)`,
          [nama, `Tambah akun baru: ${email} (${role.toUpperCase()})`, petugas]
        );

        return rows[0];
      });

      invalidateServerCache(['audit_logs:', 'spv_notif']);
      return sendJson(res, 201, { user: created });
    }

    if (action === 'update_user') {
      const targetUserId = String(body?.targetUserId || '').trim();
      if (!/^\d+$/.test(targetUserId)) {
        return sendJson(res, 400, { error: 'ID akun tidak valid.' });
      }

      const updated = await withTransaction(async (client) => {
        const { rows } = await client.query(
          'SELECT id, email, nama, role, active, token_version FROM users WHERE id = $1 FOR UPDATE',
          [targetUserId]
        );
        const target = rows[0];
        if (!target) {
          const err = new Error('Akun tidak ditemukan.');
          err.statusCode = 404;
          throw err;
        }

        const nextNama =
          body?.nama !== undefined ? String(body.nama).trim().slice(0, 60) : target.nama;
        const nextRole =
          body?.role !== undefined ? String(body.role).trim().toLowerCase() : target.role;
        const nextActive =
          body?.active !== undefined ? Boolean(body.active) : Boolean(target.active);
        const newPassword =
          body?.newPassword !== undefined ? String(body.newPassword) : '';
        const rawNewLoginId =
          body?.newLoginId !== undefined ? String(body.newLoginId).trim() : '';

        let nextEmail = null;
        if (rawNewLoginId) {
          const normalized = normalizeLoginEmail(rawNewLoginId);
          if (normalized.error) {
            const err = new Error(normalized.error);
            err.statusCode = 400;
            throw err;
          }
          if (normalized.email !== target.email.toLowerCase()) {
            const dup = await client.query(
              'SELECT id FROM users WHERE LOWER(email) = $1 AND id <> $2 LIMIT 1',
              [normalized.email, targetUserId]
            );
            if (dup.rows[0]) {
              const err = new Error(`ID login ${normalized.email} sudah dipakai akun lain.`);
              err.statusCode = 409;
              throw err;
            }
            nextEmail = normalized.email;
          }
        }

        if (nextNama.length < 2) {
          const err = new Error('Nama akun minimal 2 karakter.');
          err.statusCode = 400;
          throw err;
        }
        if (!VALID_ROLES.has(nextRole)) {
          const err = new Error('Role tidak valid.');
          err.statusCode = 400;
          throw err;
        }
        if (newPassword && (newPassword.length < 6 || newPassword.length > 100)) {
          const err = new Error('Password baru harus antara 6 - 100 karakter.');
          err.statusCode = 400;
          throw err;
        }

        if (
          String(targetUserId) === String(user.id) &&
          (!nextActive || nextRole !== 'supervisor')
        ) {
          const err = new Error(
            'Anda tidak dapat menonaktifkan atau menurunkan role akun Anda sendiri.'
          );
          err.statusCode = 400;
          throw err;
        }

        if (target.role === 'supervisor' && target.active && (!nextActive || nextRole !== 'supervisor')) {
          const { rows: supRows } = await client.query(
            "SELECT COUNT(*)::int AS total FROM users WHERE role = 'supervisor' AND active = TRUE"
          );
          if (Number(supRows[0]?.total || 0) <= 1) {
            const err = new Error('Harus tersisa minimal 1 akun Supervisor aktif.');
            err.statusCode = 400;
            throw err;
          }
        }

        const changes = [];
        if (nextEmail) changes.push(`ID: ${target.email} → ${nextEmail}`);
        if (nextNama !== target.nama) changes.push(`Nama: ${target.nama} → ${nextNama}`);
        if (nextRole !== target.role) {
          changes.push(`Role: ${target.role.toUpperCase()} → ${nextRole.toUpperCase()}`);
        }
        if (nextActive !== Boolean(target.active)) {
          changes.push(`Status: ${target.active ? 'AKTIF' : 'NONAKTIF'} → ${nextActive ? 'AKTIF' : 'NONAKTIF'}`);
        }
        if (newPassword) changes.push('Reset password');

        const shouldBumpVersion =
          Boolean(nextEmail) ||
          nextRole !== target.role ||
          nextActive !== Boolean(target.active) ||
          Boolean(newPassword);

        const nextHash = newPassword ? await hashPassword(newPassword) : null;
        const { rows: updatedRows } = await client.query(
          `UPDATE users
           SET email = COALESCE($1, email),
               nama = $2,
               role = $3,
               active = $4,
               password_hash = COALESCE($5, password_hash),
               token_version = token_version + $6
           WHERE id = $7
           RETURNING id, email, nama, role, active, created_at`,
          [nextEmail, nextNama, nextRole, nextActive, nextHash, shouldBumpVersion ? 1 : 0, targetUserId]
        );

        const detail =
          changes.length > 0
            ? `${target.email} · ${changes.join(' · ')}`
            : `${target.email} · Pembaruan akun`;

        await client.query(
          `INSERT INTO supervisor_audit_logs
             (unit_id, kode, unit_type, imei, aksi, detail_perubahan, catatan, petugas)
           VALUES (NULL, NULL, $1, NULL, 'KELOLA AKUN', $2, NULL, $3)`,
          [nextNama, detail, petugas]
        );

        return updatedRows[0];
      });

      invalidateUserAuthCache(targetUserId);
      invalidateServerCache(['audit_logs:', 'spv_notif']);
      return sendJson(res, 200, { user: updated });
    }

    if (action === 'delete_user') {
      const targetUserId = String(body?.targetUserId || '').trim();
      if (!/^\d+$/.test(targetUserId)) {
        return sendJson(res, 400, { error: 'ID akun tidak valid.' });
      }
      if (String(targetUserId) === String(user.id)) {
        return sendJson(res, 400, { error: 'Anda tidak dapat menghapus akun Anda sendiri.' });
      }

      await withTransaction(async (client) => {
        const { rows } = await client.query(
          'SELECT id, email, nama, role, active FROM users WHERE id = $1 FOR UPDATE',
          [targetUserId]
        );
        const target = rows[0];
        if (!target) {
          const err = new Error('Akun tidak ditemukan.');
          err.statusCode = 404;
          throw err;
        }
        if (target.role === 'supervisor' && target.active) {
          const { rows: supRows } = await client.query(
            "SELECT COUNT(*)::int AS total FROM users WHERE role = 'supervisor' AND active = TRUE"
          );
          if (Number(supRows[0]?.total || 0) <= 1) {
            const err = new Error('Harus tersisa minimal 1 akun Supervisor aktif.');
            err.statusCode = 400;
            throw err;
          }
        }

        await client.query('DELETE FROM users WHERE id = $1', [targetUserId]);
        await client.query(
          `INSERT INTO supervisor_audit_logs
             (unit_id, kode, unit_type, imei, aksi, detail_perubahan, catatan, petugas)
           VALUES (NULL, NULL, $1, NULL, 'KELOLA AKUN', $2, NULL, $3)`,
          [target.nama, `Hapus permanen akun: ${target.email} (${target.role.toUpperCase()})`, petugas]
        );
      });

      invalidateUserAuthCache(targetUserId);
      invalidateServerCache(['audit_logs:', 'spv_notif']);
      return sendJson(res, 200, { ok: true });
    }

    if (action === 'force_logout_user') {
      const targetUserId = String(body?.targetUserId || '').trim();
      if (!/^\d+$/.test(targetUserId)) {
        return sendJson(res, 400, { error: 'ID akun tidak valid.' });
      }

      const { rows } = await query(
        `UPDATE users
         SET token_version = token_version + 1
         WHERE id = $1
         RETURNING id, email, nama`,
        [targetUserId]
      );
      const target = rows[0];
      if (!target) {
        return sendJson(res, 404, { error: 'Akun tidak ditemukan.' });
      }

      await query(
        `INSERT INTO supervisor_audit_logs
           (unit_id, kode, unit_type, imei, aksi, detail_perubahan, catatan, petugas)
         VALUES (NULL, NULL, $1, NULL, 'KELOLA AKUN', $2, NULL, $3)`,
        [target.nama, `Logout paksa semua sesi: ${target.email}`, petugas]
      );

      invalidateUserAuthCache(targetUserId);
      invalidateServerCache(['audit_logs:', 'spv_notif']);
      return sendJson(res, 200, { ok: true });
    }

    if (action === 'prune_history') {
      const rawDays = parseInt(body?.retentionDays || '365', 10);
      const retentionDays = Number.isFinite(rawDays) ? Math.max(90, Math.min(3650, rawDays)) : 365;

      const deletedTotal = await withTransaction(async (client) => {
        const [r1, r2, r3, r4] = await Promise.all([
          client.query(
            "DELETE FROM inbound_logs WHERE created_at < NOW() - ($1::int * INTERVAL '1 day')",
            [retentionDays]
          ),
          client.query(
            "DELETE FROM so_sessions WHERE created_at < NOW() - ($1::int * INTERVAL '1 day')",
            [retentionDays]
          ),
          client.query(
            "DELETE FROM supervisor_audit_logs WHERE created_at < NOW() - ($1::int * INTERVAL '1 day')",
            [retentionDays]
          ),
          client.query(
            "DELETE FROM account_change_requests WHERE created_at < NOW() - ($1::int * INTERVAL '1 day') AND status NOT IN ('pending', 'approved')",
            [retentionDays]
          ),
        ]);
        const total = (r1.rowCount || 0) + (r2.rowCount || 0) + (r3.rowCount || 0) + (r4.rowCount || 0);
        await client.query(
          `INSERT INTO supervisor_audit_logs
             (unit_id, kode, unit_type, imei, aksi, detail_perubahan, catatan, petugas)
           VALUES (NULL, NULL, 'DATABASE', NULL, 'KELOLA AKUN', $1, NULL, $2)`,
          [`Bersihkan log lama (> ${retentionDays} hari): ${total} baris dihapus`, petugas]
        );
        return total;
      });

      invalidateServerCache();
      return sendJson(res, 200, { ok: true, deletedTotal, retentionDays });
    }

    return sendJson(res, 400, { error: 'Aksi supervisor tidak dikenal.' });
  } catch (err) {
    if (err?.code === '23505') {
      return sendJson(res, 409, {
        error: 'Data tersebut (ID login atau IMEI) sudah terdaftar.',
      });
    }
    return sendJson(res, err?.statusCode || 500, {
      error: err?.message || 'Gagal memproses aksi Supervisor.',
    });
  }
}
