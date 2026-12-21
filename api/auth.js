import { query, withTransaction } from '../server/db.js';
import { invalidateServerCache } from '../server/cache.js';
import {
  clearSessionCookie,
  formatUser,
  hashPassword,
  normalizeLoginEmail,
  setSessionCookie,
  signSessionToken,
  verifyPassword,
} from '../server/auth.js';
import {
  checkRateLimit,
  clearRateLimit,
  getAuthenticatedUser,
  getClientIp,
  getQuery,
  invalidateUserAuthCache,
  readJsonBody,
  recordRateLimitFailure,
  requireAuth,
  sendJson,
  verifyMutationOrigin,
} from '../server/http.js';

const LOGIN_RATE_OPTS = {
  maxAttempts: 5,
  windowSeconds: 600,
  lockSeconds: 600,
};

function sanitizeEmployeeRequest(row) {
  if (!row) return null;
  const nowMs = Date.now();
  const expiresMs = row.otp_expires_at ? new Date(row.otp_expires_at).getTime() : 0;
  const isExpiredOtp = row.status === 'approved' && (!expiresMs || expiresMs <= nowMs);
  return {
    id: String(row.id),
    current_email: row.current_email,
    requested_email: row.requested_email || null,
    change_password: Boolean(row.has_password_change),
    catatan: row.catatan || null,
    status: row.status,
    isExpiredOtp,
    otp_attempts: Number(row.otp_attempts || 0),
    otp_expires_at: row.otp_expires_at || null,
    reviewed_by: row.reviewed_by || null,
    reviewed_at: row.reviewed_at || null,
    created_at: row.created_at,
  };
}

export default async function handler(req, res) {
  if (req.method === 'GET') {
    try {
      const user = await getAuthenticatedUser(req);
      const params = getQuery(req);
      const scope = String(params.get('scope') || '').trim().toLowerCase();

      if (scope === 'change_request') {
        if (!user) {
          return sendJson(res, 401, { error: 'Sesi login tidak valid.' });
        }
        const { rows } = await query(
          `SELECT id, current_email, requested_email,
                  (pending_password_hash IS NOT NULL) AS has_password_change,
                  catatan, status, otp_attempts, otp_expires_at,
                  reviewed_by, reviewed_at, created_at
           FROM account_change_requests
           WHERE user_id = $1 AND status IN ('pending', 'approved')
           ORDER BY created_at DESC
           LIMIT 1`,
          [user.id]
        );
        return sendJson(res, 200, {
          user,
          activeRequest: sanitizeEmployeeRequest(rows[0] || null),
        });
      }

      return sendJson(res, 200, { user: user || null });
    } catch (err) {
      return sendJson(res, 500, {
        user: null,
        error: err?.message || 'Gagal mengecek sesi login.',
      });
    }
  }

  if (req.method !== 'POST') {
    return sendJson(res, 405, { error: 'Method tidak didukung.' });
  }

  if (!verifyMutationOrigin(req, res)) return;

  let body = {};
  try {
    body = await readJsonBody(req);
  } catch (err) {
    return sendJson(res, err?.statusCode || 400, {
      error: err?.message || 'Payload tidak valid.',
    });
  }

  const action = String(body?.action || '').trim().toLowerCase();

  if (action === 'logout') {
    clearSessionCookie(res, req);
    return sendJson(res, 200, { ok: true });
  }

  if (action === 'login') {
    const rawId = String(body?.identifier ?? body?.email ?? '').trim().toLowerCase();
    const password = String(body?.password || '');

    if (!rawId || !password) {
      return sendJson(res, 400, { error: 'Masukkan ID dan password terlebih dahulu.' });
    }

    const ip = getClientIp(req);
    const rateKey = `login:${ip}:${rawId.slice(0, 80)}`;
    const limitState = await checkRateLimit(rateKey, LOGIN_RATE_OPTS);
    if (!limitState.allowed) {
      res.setHeader('Retry-After', String(limitState.retryAfterSeconds));
      return sendJson(res, 429, {
        error: `Terlalu banyak percobaan gagal. Akun dikunci sementara (${Math.ceil(
          limitState.retryAfterSeconds / 60
        )} menit).`,
      });
    }

    try {
      let rows = [];
      if (rawId.includes('@')) {
        const resDb = await query(
          'SELECT id, email, nama, role, password_hash, active, token_version FROM users WHERE LOWER(email) = $1 LIMIT 1',
          [rawId]
        );
        rows = resDb.rows;
      } else {
        const resDb = await query(
          `SELECT id, email, nama, role, password_hash, active, token_version
           FROM users
           WHERE LOWER(email) IN ($1, $2)
           ORDER BY CASE WHEN LOWER(email) LIKE '%@palucagada.local' THEN 0 ELSE 1 END
           LIMIT 1`,
          [`${rawId}@palucagada.local`, `${rawId}@ceesstore.local`]
        );
        rows = resDb.rows;
      }

      const userRow = rows[0];
      if (!userRow || !userRow.active || !(await verifyPassword(password, userRow.password_hash))) {
        const fail = await recordRateLimitFailure(rateKey, LOGIN_RATE_OPTS);
        if (fail.locked) {
          res.setHeader('Retry-After', String(fail.retryAfterSeconds));
          return sendJson(res, 429, {
            error: 'Terlalu banyak percobaan gagal. Akun dikunci sementara 10 menit.',
          });
        }
        return sendJson(res, 401, {
          error: 'ID atau password salah. Periksa kembali dari admin.',
        });
      }

      await clearRateLimit(rateKey);
      invalidateUserAuthCache(userRow.id);
      const formattedUser = formatUser(userRow);
      const token = signSessionToken(formattedUser);
      setSessionCookie(res, token, req);

      const isNativeApk = String(req?.headers?.['x-app-client'] || '').toLowerCase() === 'capacitor-apk';
      return sendJson(res, 200, {
        user: formattedUser,
        ...(isNativeApk ? { token } : {}),
      });
    } catch (err) {
      return sendJson(res, 500, {
        error: err?.message || 'Gagal memproses login ke server.',
      });
    }
  }

  if (action === 'change_password') {
    const user = await requireAuth(req, res);
    if (!user) return;

    // Anti-fraud: Karyawan WAJIB mengajukan permintaan & verifikasi kode OTP Supervisor
    if (user.role !== 'supervisor') {
      return sendJson(res, 403, {
        error:
          'Karyawan tidak dapat mengubah ID/Password secara langsung. Ajukan permintaan dan masukkan kode OTP persetujuan dari Supervisor.',
      });
    }

    const currentPassword = String(body?.currentPassword || '');
    const newPassword = String(body?.newPassword || '');
    const rawNewLoginId = String(body?.newLoginId || '').trim();

    if (!currentPassword) {
      return sendJson(res, 400, { error: 'Password saat ini wajib diisi.' });
    }
    if (!newPassword && !rawNewLoginId) {
      return sendJson(res, 400, { error: 'Isi ID Login baru atau Password baru.' });
    }
    if (newPassword && (newPassword.length < 6 || newPassword.length > 100)) {
      return sendJson(res, 400, { error: 'Password baru harus antara 6 - 100 karakter.' });
    }
    if (newPassword && newPassword === currentPassword) {
      return sendJson(res, 400, { error: 'Password baru harus berbeda dari password lama.' });
    }

    let nextEmail = null;
    if (rawNewLoginId) {
      const normalized = normalizeLoginEmail(rawNewLoginId);
      if (normalized.error) return sendJson(res, 400, { error: normalized.error });
      if (normalized.email !== user.email.toLowerCase()) {
        nextEmail = normalized.email;
      }
    }
    if (!newPassword && !nextEmail) {
      return sendJson(res, 400, { error: 'Tidak ada perubahan ID atau Password yang baru.' });
    }

    try {
      const { rows } = await query(
        'SELECT id, email, nama, role, password_hash, active, token_version FROM users WHERE id = $1 LIMIT 1',
        [user.id]
      );
      const userRow = rows[0];
      if (!userRow || !userRow.active || !(await verifyPassword(currentPassword, userRow.password_hash))) {
        return sendJson(res, 401, { error: 'Password saat ini tidak sesuai.' });
      }

      const updatedUser = await withTransaction(async (client) => {
        if (nextEmail) {
          const dup = await client.query(
            'SELECT id FROM users WHERE LOWER(email) = $1 AND id <> $2 LIMIT 1',
            [nextEmail, user.id]
          );
          if (dup.rows[0]) {
            const err = new Error(`ID login ${nextEmail} sudah dipakai akun lain.`);
            err.statusCode = 409;
            throw err;
          }
        }

        const nextHash = newPassword ? await hashPassword(newPassword) : null;
        const { rows: updatedRows } = await client.query(
          `UPDATE users
           SET email = COALESCE($1, email),
               password_hash = COALESCE($2, password_hash),
               token_version = token_version + 1
           WHERE id = $3
           RETURNING id, email, nama, role, active, token_version`,
          [nextEmail, nextHash, user.id]
        );

        const changes = [];
        if (nextEmail) changes.push(`ID: ${userRow.email} → ${nextEmail}`);
        if (newPassword) changes.push('Ubah password');

        await client.query(
          `INSERT INTO supervisor_audit_logs
             (unit_id, kode, unit_type, imei, aksi, detail_perubahan, catatan, petugas)
           VALUES (NULL, NULL, $1, NULL, 'KELOLA AKUN', $2, NULL, $3)`,
          [userRow.nama, `Supervisor perbarui akun sendiri: ${changes.join(' · ')}`, userRow.nama]
        );

        return formatUser(updatedRows[0]);
      });

      invalidateUserAuthCache(user.id);
      invalidateServerCache(['audit_logs:', 'spv_notif']);
      const newToken = signSessionToken(updatedUser);
      setSessionCookie(res, newToken, req);

      const isNativeApk = String(req?.headers?.['x-app-client'] || '').toLowerCase() === 'capacitor-apk';
      return sendJson(res, 200, {
        ok: true,
        user: updatedUser,
        ...(isNativeApk ? { token: newToken } : {}),
      });
    } catch (err) {
      return sendJson(res, err?.statusCode || 500, {
        error: err?.message || 'Gagal memperbarui akun.',
      });
    }
  }

  if (action === 'request_account_change') {
    const user = await requireAuth(req, res);
    if (!user) return;

    const currentPassword = String(body?.currentPassword || '');
    const rawNewLoginId = String(body?.newLoginId || '').trim();
    const newPassword = String(body?.newPassword || '');
    const catatan = String(body?.catatan || '').trim().slice(0, 200) || null;

    if (!currentPassword) {
      return sendJson(res, 400, { error: 'Masukkan password saat ini untuk verifikasi.' });
    }
    if (!rawNewLoginId && !newPassword) {
      return sendJson(res, 400, { error: 'Isi ID Login baru dan/atau Password baru.' });
    }
    if (newPassword && (newPassword.length < 6 || newPassword.length > 100)) {
      return sendJson(res, 400, { error: 'Password baru harus antara 6 - 100 karakter.' });
    }
    if (newPassword && newPassword === currentPassword) {
      return sendJson(res, 400, { error: 'Password baru harus berbeda dari password saat ini.' });
    }

    let requestedEmail = null;
    if (rawNewLoginId) {
      const normalized = normalizeLoginEmail(rawNewLoginId);
      if (normalized.error) return sendJson(res, 400, { error: normalized.error });
      if (normalized.email === user.email.toLowerCase()) {
        return sendJson(res, 400, { error: 'ID login baru sama dengan ID Anda saat ini.' });
      }
      requestedEmail = normalized.email;
    }

    const rateKey = `acc_req:${user.id}`;
    const limitState = await checkRateLimit(rateKey, {
      maxAttempts: 5,
      windowSeconds: 600,
      lockSeconds: 600,
    });
    if (!limitState.allowed) {
      return sendJson(res, 429, {
        error: 'Terlalu banyak percobaan password salah. Tunggu sebentar lalu coba lagi.',
      });
    }

    try {
      const { rows } = await query(
        'SELECT id, email, nama, password_hash, active FROM users WHERE id = $1 LIMIT 1',
        [user.id]
      );
      const userRow = rows[0];
      if (!userRow || !userRow.active || !(await verifyPassword(currentPassword, userRow.password_hash))) {
        await recordRateLimitFailure(rateKey, {
          maxAttempts: 5,
          windowSeconds: 600,
          lockSeconds: 600,
        });
        return sendJson(res, 401, { error: 'Password saat ini tidak sesuai.' });
      }
      await clearRateLimit(rateKey);

      const created = await withTransaction(async (client) => {
        if (requestedEmail) {
          const dup = await client.query(
            'SELECT id FROM users WHERE LOWER(email) = $1 AND id <> $2 LIMIT 1',
            [requestedEmail, user.id]
          );
          if (dup.rows[0]) {
            const err = new Error(`ID login ${requestedEmail} sudah digunakan akun lain.`);
            err.statusCode = 409;
            throw err;
          }
        }

        await client.query(
          `UPDATE account_change_requests
           SET status = 'cancelled', otp_hash = NULL, otp_cipher = NULL, pending_password_hash = NULL
           WHERE user_id = $1 AND status IN ('pending', 'approved')`,
          [user.id]
        );

        const pendingHash = newPassword ? await hashPassword(newPassword) : null;
        const { rows: inserted } = await client.query(
          `INSERT INTO account_change_requests
             (user_id, current_email, requested_email, pending_password_hash, catatan, status)
           VALUES ($1, $2, $3, $4, $5, 'pending')
           RETURNING id, current_email, requested_email,
                     (pending_password_hash IS NOT NULL) AS has_password_change,
                     catatan, status, otp_attempts, otp_expires_at,
                     reviewed_by, reviewed_at, created_at`,
          [user.id, userRow.email, requestedEmail, pendingHash, catatan]
        );

        return sanitizeEmployeeRequest(inserted[0]);
      });

      invalidateServerCache(['spv_notif']);
      return sendJson(res, 201, { ok: true, request: created });
    } catch (err) {
      return sendJson(res, err?.statusCode || 500, {
        error: err?.message || 'Gagal mengirim permintaan ke Supervisor.',
      });
    }
  }

  if (action === 'cancel_account_change') {
    const user = await requireAuth(req, res);
    if (!user) return;
    try {
      await query(
        `UPDATE account_change_requests
         SET status = 'cancelled', otp_hash = NULL, otp_cipher = NULL, pending_password_hash = NULL
         WHERE user_id = $1 AND status IN ('pending', 'approved')`,
        [user.id]
      );
      invalidateServerCache(['spv_notif']);
      return sendJson(res, 200, { ok: true });
    } catch (err) {
      return sendJson(res, 500, { error: err?.message || 'Gagal membatalkan permintaan.' });
    }
  }

  if (action === 'verify_account_change_otp') {
    const user = await requireAuth(req, res);
    if (!user) return;

    const requestId = String(body?.requestId || '').trim();
    const otpCode = String(body?.otpCode || '').replace(/\D/g, '');
    if (!/^\d+$/.test(requestId) || otpCode.length !== 6) {
      return sendJson(res, 400, { error: 'Masukkan 6 digit kode OTP yang valid dari Supervisor.' });
    }

    try {
      const { rows } = await query(
        `SELECT * FROM account_change_requests
         WHERE id = $1 AND user_id = $2
         LIMIT 1`,
        [requestId, user.id]
      );
      const reqRow = rows[0];
      if (!reqRow || reqRow.status !== 'approved') {
        return sendJson(res, 400, {
          error: 'Permintaan tidak ditemukan atau belum disetujui Supervisor.',
        });
      }

      if (!reqRow.otp_expires_at || new Date(reqRow.otp_expires_at).getTime() <= Date.now()) {
        return sendJson(res, 400, {
          error: 'Kode OTP sudah kadaluarsa (10 menit). Minta Supervisor menerbitkan kode OTP baru.',
        });
      }

      if (Number(reqRow.otp_attempts || 0) >= 5) {
        return sendJson(res, 429, {
          error: 'Kode OTP hangus karena 5x salah percobaan. Ajukan ulang permintaan ke Supervisor.',
        });
      }

      if (!reqRow.otp_hash || !(await verifyPassword(otpCode, reqRow.otp_hash))) {
        // Increment di luar transaksi supaya tidak ikut ter-rollback
        const { rows: failRows } = await query(
          `UPDATE account_change_requests
           SET otp_attempts = otp_attempts + 1,
               status = CASE WHEN otp_attempts + 1 >= 5 THEN 'rejected' ELSE status END,
               otp_hash = CASE WHEN otp_attempts + 1 >= 5 THEN NULL ELSE otp_hash END,
               otp_cipher = CASE WHEN otp_attempts + 1 >= 5 THEN NULL ELSE otp_cipher END,
               pending_password_hash = CASE WHEN otp_attempts + 1 >= 5 THEN NULL ELSE pending_password_hash END
           WHERE id = $1
           RETURNING otp_attempts, status`,
          [requestId]
        );
        invalidateServerCache(['spv_notif']);
        const used = Number(failRows[0]?.otp_attempts || 5);
        const remaining = Math.max(0, 5 - used);
        return sendJson(res, remaining === 0 ? 429 : 401, {
          error:
            remaining === 0
              ? 'Kode OTP salah 5x dan otomatis hangus. Ajukan ulang permintaan ke Supervisor.'
              : `Kode OTP salah. Sisa percobaan: ${remaining}x.`,
        });
      }

      const updatedUser = await withTransaction(async (client) => {
        if (reqRow.requested_email) {
          const dup = await client.query(
            'SELECT id FROM users WHERE LOWER(email) = $1 AND id <> $2 LIMIT 1',
            [reqRow.requested_email, user.id]
          );
          if (dup.rows[0]) {
            const err = new Error(
              `ID login ${reqRow.requested_email} sudah dipakai akun lain. Ajukan ulang dengan ID berbeda.`
            );
            err.statusCode = 409;
            throw err;
          }
        }

        const { rows: uRows } = await client.query(
          `UPDATE users
           SET email = COALESCE($1, email),
               password_hash = COALESCE($2, password_hash),
               token_version = token_version + 1
           WHERE id = $3
           RETURNING id, email, nama, role, active, token_version`,
          [reqRow.requested_email || null, reqRow.pending_password_hash || null, user.id]
        );

        await client.query(
          `UPDATE account_change_requests
           SET status = 'completed',
               otp_hash = NULL,
               otp_cipher = NULL,
               pending_password_hash = NULL,
               completed_at = NOW()
           WHERE id = $1`,
          [requestId]
        );

        const changes = [];
        if (reqRow.requested_email) {
          changes.push(`ID: ${reqRow.current_email} → ${reqRow.requested_email}`);
        }
        if (reqRow.pending_password_hash) {
          changes.push('Ganti password');
        }

        await client.query(
          `INSERT INTO supervisor_audit_logs
             (unit_id, kode, unit_type, imei, aksi, detail_perubahan, catatan, petugas)
           VALUES (NULL, NULL, $1, NULL, 'KELOLA AKUN', $2, $3, $4)`,
          [
            uRows[0].nama,
            `Ubah akun via OTP Supervisor: ${changes.join(' · ')}`,
            reqRow.catatan || null,
            reqRow.reviewed_by || 'Supervisor',
          ]
        );

        return formatUser(uRows[0]);
      });

      invalidateUserAuthCache(user.id);
      invalidateServerCache(['audit_logs:', 'spv_notif']);
      const newToken = signSessionToken(updatedUser);
      setSessionCookie(res, newToken, req);

      const isNativeApk = String(req?.headers?.['x-app-client'] || '').toLowerCase() === 'capacitor-apk';
      return sendJson(res, 200, {
        ok: true,
        user: updatedUser,
        ...(isNativeApk ? { token: newToken } : {}),
      });
    } catch (err) {
      return sendJson(res, err?.statusCode || 500, {
        error: err?.message || 'Gagal memverifikasi kode OTP.',
      });
    }
  }

  return sendJson(res, 400, { error: 'Aksi auth tidak dikenal.' });
}
