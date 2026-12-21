-- PALUCAGADA GADGET — PostgreSQL Schema (Idempotent)
-- Jalankan dengan: npm run db:init

CREATE TABLE IF NOT EXISTS users (
  id BIGSERIAL PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  nama TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('karyawan', 'supervisor')) DEFAULT 'karyawan',
  password_hash TEXT NOT NULL,
  active BOOLEAN NOT NULL DEFAULT TRUE,
  token_version INTEGER NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE users ADD COLUMN IF NOT EXISTS token_version INTEGER NOT NULL DEFAULT 1;

CREATE TABLE IF NOT EXISTS auth_rate_limits (
  key TEXT PRIMARY KEY,
  attempts INTEGER NOT NULL DEFAULT 1,
  window_start TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  locked_until TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS units (
  id BIGSERIAL PRIMARY KEY,
  kode TEXT NOT NULL UNIQUE,
  type TEXT NOT NULL,
  garansi TEXT NOT NULL DEFAULT '',
  warna TEXT NOT NULL,
  ex TEXT NOT NULL DEFAULT '',
  bh INTEGER NOT NULL CHECK (bh >= 1 AND bh <= 100),
  imei TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('dicetak', 'aktif', 'terjual', 'void')) DEFAULT 'dicetak',
  catatan TEXT,
  created_by TEXT,
  masuk_by TEXT,
  terjual_by TEXT,
  terjual_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE units ADD COLUMN IF NOT EXISTS masuk_by TEXT;
ALTER TABLE units ADD COLUMN IF NOT EXISTS terjual_by TEXT;

-- IMEI unik untuk stok aktif/dicetak; unit terjual/void boleh didaftarkan ulang (Trade-In / Beli Balik)
CREATE UNIQUE INDEX IF NOT EXISTS idx_units_unique_active_imei
  ON units (imei)
  WHERE status IN ('dicetak', 'aktif');

CREATE INDEX IF NOT EXISTS idx_units_status ON units (status);
CREATE INDEX IF NOT EXISTS idx_units_created_at ON units (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_units_imei ON units (imei);

CREATE TABLE IF NOT EXISTS inbound_logs (
  id BIGSERIAL PRIMARY KEY,
  tanggal DATE NOT NULL,
  petugas TEXT NOT NULL,
  unit_ids BIGINT[] NOT NULL DEFAULT '{}',
  jumlah INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_inbound_logs_created_at ON inbound_logs (created_at DESC);

CREATE TABLE IF NOT EXISTS so_sessions (
  id BIGSERIAL PRIMARY KEY,
  tanggal DATE NOT NULL,
  petugas TEXT NOT NULL,
  total_aktif INTEGER NOT NULL DEFAULT 0,
  ditemukan_count INTEGER NOT NULL DEFAULT 0,
  tidak_ditemukan_count INTEGER NOT NULL DEFAULT 0,
  ditemukan_units JSONB NOT NULL DEFAULT '[]'::jsonb,
  tidak_ditemukan_units JSONB NOT NULL DEFAULT '[]'::jsonb,
  dobel_scans JSONB NOT NULL DEFAULT '[]'::jsonb,
  tidak_dikenal_scans JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_so_sessions_tanggal ON so_sessions (tanggal DESC);
CREATE INDEX IF NOT EXISTS idx_so_sessions_created_at ON so_sessions (created_at DESC);

CREATE TABLE IF NOT EXISTS supervisor_audit_logs (
  id BIGSERIAL PRIMARY KEY,
  unit_id BIGINT REFERENCES units(id) ON DELETE SET NULL,
  kode TEXT,
  unit_type TEXT,
  imei TEXT,
  aksi TEXT NOT NULL CHECK (aksi IN ('UBAH STATUS', 'VOID UNIT', 'EDIT DATA UNIT', 'CETAK ULANG QR', 'KELOLA AKUN')),
  detail_perubahan TEXT NOT NULL,
  catatan TEXT,
  petugas TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE supervisor_audit_logs DROP CONSTRAINT IF EXISTS supervisor_audit_logs_aksi_check;
ALTER TABLE supervisor_audit_logs ADD CONSTRAINT supervisor_audit_logs_aksi_check
  CHECK (aksi IN ('UBAH STATUS', 'VOID UNIT', 'EDIT DATA UNIT', 'CETAK ULANG QR', 'KELOLA AKUN'));

CREATE INDEX IF NOT EXISTS idx_supervisor_audit_logs_created_at ON supervisor_audit_logs (created_at DESC);

CREATE TABLE IF NOT EXISTS account_change_requests (
  id BIGSERIAL PRIMARY KEY,
  user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  current_email TEXT NOT NULL,
  requested_email TEXT,
  pending_password_hash TEXT,
  catatan TEXT,
  status TEXT NOT NULL CHECK (status IN ('pending', 'approved', 'completed', 'rejected', 'cancelled')) DEFAULT 'pending',
  otp_hash TEXT,
  otp_cipher TEXT,
  otp_attempts INTEGER NOT NULL DEFAULT 0,
  otp_expires_at TIMESTAMPTZ,
  reviewed_by TEXT,
  reviewed_at TIMESTAMPTZ,
  completed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_acc_req_user_status ON account_change_requests (user_id, status);
CREATE INDEX IF NOT EXISTS idx_acc_req_created_at ON account_change_requests (created_at DESC);
