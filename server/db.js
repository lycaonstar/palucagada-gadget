import { neon, Pool } from '@neondatabase/serverless';
import { getEnv } from './runtimeEnv.js';

function getConnectionString() {
  const connectionString = getEnv('DATABASE_URL').trim();
  if (!connectionString) {
    throw new Error(
      'Konfigurasi DATABASE_URL belum diisi. Tambahkan DATABASE_URL PostgreSQL di .env atau Cloudflare Secrets.'
    );
  }
  return connectionString;
}

export function getPool() {
  return new Pool({ connectionString: getConnectionString() });
}

export async function query(text, params = []) {
  const sql = neon(getConnectionString(), { fullResults: true });
  return sql.query(text, params);
}

export async function withTransaction(fn) {
  const pool = new Pool({ connectionString: getConnectionString() });
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    try {
      await client.query('ROLLBACK');
    } catch {
      // Abaikan error rollback sekunder
    }
    throw err;
  } finally {
    client.release();
    try {
      await pool.end();
    } catch {
      // Abaikan error cleanup pool
    }
  }
}
