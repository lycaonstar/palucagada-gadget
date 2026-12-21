import { query } from '../server/db.js';
import { getEnv } from '../server/runtimeEnv.js';
import { sendJson } from '../server/http.js';

function getVersionInfo() {
  return {
    latest: getEnv('APP_LATEST_VERSION').trim() || '1.0.5',
    min: getEnv('APP_MIN_VERSION').trim() || '1.0.5',
    downloadUrl: getEnv('APP_UPDATE_URL').trim() || '',
    otaManifestUrl:
      getEnv('APP_OTA_MANIFEST_URL').trim() ||
      'https://palucagada-gadget.palucagada-gadget.workers.dev/ota-manifest.json',
    notes: getEnv('APP_UPDATE_NOTES').trim() || '',
  };
}

export default async function handler(req, res) {
  if (req.method !== 'GET') {
    return sendJson(res, 405, { error: 'Method tidak didukung.' });
  }

  try {
    const { rows } = await query('SELECT NOW() AS now');
    return sendJson(res, 200, {
      ok: true,
      db: 'postgresql',
      time: rows[0]?.now || new Date().toISOString(),
      version: getVersionInfo(),
    });
  } catch (err) {
    return sendJson(res, 500, {
      ok: false,
      error: err?.message || 'Gagal terhubung ke PostgreSQL.',
      version: getVersionInfo(),
    });
  }
}
