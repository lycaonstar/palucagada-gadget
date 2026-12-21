import { query } from '../server/db.js';
import { getServerCache, setServerCache } from '../server/cache.js';
import { requireAuth, sendJson } from '../server/http.js';

const STATS_CACHE_KEY = 'stats';
const STATS_CACHE_TTL_MS = 25000;

export default async function handler(req, res) {
  if (req.method !== 'GET') {
    return sendJson(res, 405, { error: 'Method tidak didukung.' });
  }

  const user = await requireAuth(req, res);
  if (!user) return;

  const cached = getServerCache(STATS_CACHE_KEY);
  if (cached) {
    return sendJson(res, 200, cached);
  }

  try {
    const { rows } = await query(
      'SELECT status, COUNT(*)::int AS total FROM units GROUP BY status'
    );

    const counts = {
      aktif: 0,
      terjual: 0,
      dicetak: 0,
      void: 0,
    };

    for (const row of rows) {
      const key = String(row?.status || '').trim().toLowerCase();
      if (Object.prototype.hasOwnProperty.call(counts, key)) {
        const total = Number(row?.total);
        counts[key] = Number.isFinite(total) && total >= 0 ? total : 0;
      }
    }

    setServerCache(STATS_CACHE_KEY, counts, STATS_CACHE_TTL_MS);
    return sendJson(res, 200, counts);
  } catch (err) {
    return sendJson(res, 500, {
      error: err?.message || 'Gagal memuat ringkasan stok.',
    });
  }
}
