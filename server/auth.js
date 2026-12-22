import crypto from 'node:crypto';
import { getEnv } from './runtimeEnv.js';

export const SESSION_COOKIE_NAME = 'cees_session';
const TOKEN_TTL_SECONDS = 60 * 60 * 24 * 30; // 30 hari (tetap login kecuali tekan Logout / dicabut Supervisor)
const PBKDF2_ITERATIONS = 100000; // Batas maksimum native WebCrypto di Cloudflare Workers

let warnedDevSecret = false;

function getAuthSecret() {
  const secret = getEnv('AUTH_SECRET').trim();
  if (secret) return secret;

  if (getEnv('NODE_ENV') === 'production' || getEnv('CLOUDFLARE') === '1') {
    throw new Error(
      'Konfigurasi AUTH_SECRET belum diisi. Tambahkan AUTH_SECRET minimal 32 karakter di Cloudflare Secrets.'
    );
  }

  if (!warnedDevSecret) {
    warnedDevSecret = true;
    console.warn(
      '[Palucagada Auth] AUTH_SECRET belum diset di .env, memakai secret sementara khusus development lokal.'
    );
  }
  return 'palucagada-gadget-local-dev-secret-change-in-production';
}

function base64UrlEncode(input) {
  const buf = Buffer.isBuffer(input) ? input : Buffer.from(String(input), 'utf8');
  return buf.toString('base64url');
}

function base64UrlDecode(input) {
  return Buffer.from(String(input), 'base64url').toString('utf8');
}

async function derivePbkdf2(password, saltBytes, iterations) {
  const subtle = globalThis.crypto.subtle;
  const enc = new TextEncoder();
  const baseKey = await subtle.importKey(
    'raw',
    enc.encode(String(password)),
    { name: 'PBKDF2' },
    false,
    ['deriveBits']
  );
  const derivedBits = await subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt: saltBytes,
      iterations,
      hash: 'SHA-256',
    },
    baseKey,
    256
  );
  return Buffer.from(new Uint8Array(derivedBits));
}

export async function hashPassword(password) {
  const saltBytes = globalThis.crypto.getRandomValues(new Uint8Array(16));
  const saltHex = Buffer.from(saltBytes).toString('hex');
  const derivedBuf = await derivePbkdf2(password, saltBytes, PBKDF2_ITERATIONS);
  return `pbkdf2:${PBKDF2_ITERATIONS}:${saltHex}:${derivedBuf.toString('hex')}`;
}

export async function verifyPassword(password, storedHash) {
  const parts = String(storedHash || '').split(':');

  if (parts.length === 4 && parts[0] === 'pbkdf2') {
    const iterations = parseInt(parts[1], 10);
    const saltHex = parts[2];
    const expectedHex = parts[3];
    if (!Number.isFinite(iterations) || iterations < 1000 || iterations > 100000 || !saltHex || !expectedHex) {
      return false;
    }
    const saltBytes = Uint8Array.from(Buffer.from(saltHex, 'hex'));
    const expectedBuf = Buffer.from(expectedHex, 'hex');
    const derivedBuf = await derivePbkdf2(password, saltBytes, iterations);
    if (derivedBuf.length !== expectedBuf.length) return false;
    return crypto.timingSafeEqual(derivedBuf, expectedBuf);
  }

  if (parts.length === 3 && parts[0] === 'scrypt') {
    const [, salt, expectedHex] = parts;
    if (!salt || !expectedHex) return false;
    const expectedBuf = Buffer.from(expectedHex, 'hex');
    const derivedBuf = crypto.scryptSync(String(password), salt, expectedBuf.length);
    if (derivedBuf.length !== expectedBuf.length) return false;
    return crypto.timingSafeEqual(derivedBuf, expectedBuf);
  }

  return false;
}

export function signSessionToken(user) {
  const nowSec = Math.floor(Date.now() / 1000);
  const header = { alg: 'HS256', typ: 'JWT' };
  const payload = {
    sub: String(user.id),
    email: user.email,
    nama: user.nama,
    role: user.role,
    ver: Number(user.token_version || 1),
    iat: nowSec,
    exp: nowSec + TOKEN_TTL_SECONDS,
  };

  const encodedHeader = base64UrlEncode(JSON.stringify(header));
  const encodedPayload = base64UrlEncode(JSON.stringify(payload));
  const signingInput = `${encodedHeader}.${encodedPayload}`;
  const sig = crypto
    .createHmac('sha256', getAuthSecret())
    .update(signingInput)
    .digest('base64url');

  return `${signingInput}.${sig}`;
}

export function verifySessionToken(token) {
  if (!token || typeof token !== 'string') return null;

  const parts = token.split('.');
  if (parts.length !== 3) return null;

  const [encodedHeader, encodedPayload, sig] = parts;
  if (!encodedHeader || !encodedPayload || !sig) return null;

  const signingInput = `${encodedHeader}.${encodedPayload}`;
  const expectedSig = crypto
    .createHmac('sha256', getAuthSecret())
    .update(signingInput)
    .digest('base64url');

  const sigBuf = Buffer.from(sig, 'utf8');
  const expectedBuf = Buffer.from(expectedSig, 'utf8');
  if (sigBuf.length !== expectedBuf.length) return null;
  if (!crypto.timingSafeEqual(sigBuf, expectedBuf)) return null;

  try {
    const payload = JSON.parse(base64UrlDecode(encodedPayload));
    const nowSec = Math.floor(Date.now() / 1000);
    if (!payload?.sub || typeof payload.exp !== 'number' || payload.exp <= nowSec) {
      return null;
    }
    return payload;
  } catch {
    return null;
  }
}

export function formatUser(row) {
  if (!row) return null;
  const role = String(row.role || 'karyawan').toLowerCase();
  const nama = String(row.nama || row.email?.split('@')[0] || 'Staf Toko');
  return {
    id: String(row.id),
    email: row.email,
    nama,
    role,
    token_version: Number(row.token_version || 1),
    user_metadata: { nama },
    app_metadata: { role },
  };
}

export function parseCookies(req) {
  const raw = req?.headers?.cookie;
  const result = {};
  if (!raw || typeof raw !== 'string') return result;

  for (const part of raw.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (!key) continue;
    try {
      result[key] = decodeURIComponent(val);
    } catch {
      result[key] = val;
    }
  }
  return result;
}

function isSecureRequest(req) {
  const proto = String(req?.headers?.['x-forwarded-proto'] || '').toLowerCase();
  if (proto === 'https') return true;
  if (req?.socket?.encrypted) return true;
  return getEnv('CLOUDFLARE') === '1' || getEnv('NODE_ENV') === 'production';
}

export function setSessionCookie(res, token, req) {
  // Max-Age 30 hari agar sesi tetap tersimpan saat aplikasi ditutup (logout hanya saat tekan Keluar atau dicabut server)
  const parts = [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Strict',
    `Max-Age=${TOKEN_TTL_SECONDS}`,
  ];
  if (isSecureRequest(req)) {
    parts.push('Secure');
  }
  res.setHeader('Set-Cookie', parts.join('; '));
}

export function clearSessionCookie(res, req) {
  const parts = [
    `${SESSION_COOKIE_NAME}=`,
    'Path=/',
    'HttpOnly',
    'SameSite=Strict',
    'Max-Age=0',
  ];
  if (isSecureRequest(req)) {
    parts.push('Secure');
  }
  res.setHeader('Set-Cookie', parts.join('; '));
}

function getOtpEncryptionKey() {
  return crypto.createHash('sha256').update(`otp:${getAuthSecret()}`).digest();
}

export function encryptOtp(plainOtp) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', getOtpEncryptionKey(), iv);
  const encrypted = Buffer.concat([
    cipher.update(String(plainOtp), 'utf8'),
    cipher.final(),
  ]);
  const tag = cipher.getAuthTag();
  return `${iv.toString('hex')}:${tag.toString('hex')}:${encrypted.toString('hex')}`;
}

export function decryptOtp(cipherText) {
  const parts = String(cipherText || '').split(':');
  if (parts.length !== 3) return '';
  try {
    const [ivHex, tagHex, encHex] = parts;
    const decipher = crypto.createDecipheriv(
      'aes-256-gcm',
      getOtpEncryptionKey(),
      Buffer.from(ivHex, 'hex')
    );
    decipher.setAuthTag(Buffer.from(tagHex, 'hex'));
    const decrypted = Buffer.concat([
      decipher.update(Buffer.from(encHex, 'hex')),
      decipher.final(),
    ]);
    return decrypted.toString('utf8');
  } catch {
    return '';
  }
}

export function normalizeLoginEmail(rawLoginId) {
  const clean = String(rawLoginId || '').trim().toLowerCase();
  if (!clean) return { email: '', error: 'ID login wajib diisi.' };
  if (clean.includes('@')) {
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clean) || clean.length > 100) {
      return { email: '', error: 'Format email/ID login tidak valid.' };
    }
    return { email: clean, error: '' };
  }
  if (!/^[a-z0-9._-]{3,32}$/.test(clean)) {
    return {
      email: '',
      error: 'ID login hanya boleh huruf kecil, angka, titik, strip, atau underscore (3 - 32 karakter).',
    };
  }
  return { email: `${clean}@palucagada.local`, error: '' };
}
