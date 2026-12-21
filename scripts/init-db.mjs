import fs from 'node:fs';
import path from 'node:path';
import { loadEnv } from '../server/loadEnv.js';
import { getPool } from '../server/db.js';
import { hashPassword } from '../server/auth.js';

loadEnv();

async function main() {
  const pool = getPool();
  const schemaPath = path.resolve(process.cwd(), 'server', 'schema.sql');
  const schemaSql = fs.readFileSync(schemaPath, 'utf8');

  console.log('Menjalankan schema PostgreSQL...');
  await pool.query(schemaSql);
  console.log('Schema berhasil dibuat/diperbarui.');

  const { rows: supCountRows } = await pool.query(
    "SELECT COUNT(*)::int AS total FROM users WHERE role = 'supervisor'"
  );
  if (Number(supCountRows[0]?.total || 0) === 0) {
    const defaultEmail = 'palucagada@palucagada.local';
    const defaultNama = 'Palucagada';
    const defaultPass = process.env.SEED_SUPERVISOR_PASSWORD || 'supervisor123';
    const passwordHash = await hashPassword(defaultPass);
    await pool.query(
      `INSERT INTO users (email, nama, role, password_hash, active, token_version)
       VALUES ($1, $2, 'supervisor', $3, TRUE, 1)
       ON CONFLICT (email) DO NOTHING`,
      [defaultEmail, defaultNama, passwordHash]
    );
    console.log(`+ Akun Supervisor awal dibuat: ${defaultEmail}`);
  } else {
    console.log('= Akun Supervisor sudah tersedia di database.');
  }

  console.log('Inisialisasi PostgreSQL selesai.');
  await pool.end();
}

main().catch((err) => {
  console.error('Gagal inisialisasi PostgreSQL:', err?.message || err);
  process.exit(1);
});
