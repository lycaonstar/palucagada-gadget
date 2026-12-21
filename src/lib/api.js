import { clearCache, invalidateCacheForTables } from './cache';

const SYNC_CHANNEL_NAME = 'cees-sync';
const SYNC_EVENT_NAME = 'cees:data-changed';
export const UNAUTHORIZED_EVENT_NAME = 'cees:unauthorized';

const CLOUDFLARE_API_ORIGIN = 'https://palucagada-gadget.palucagada-gadget.workers.dev';
const IS_CAPACITOR_RUNTIME =
  typeof window !== 'undefined' &&
  (Boolean(window.PalucagadaAndroid) ||
    Boolean(window.Capacitor?.isNativePlatform?.()) ||
    (window.location?.protocol === 'https:' && window.location?.hostname === 'localhost'));
const API_BASE_URL = String(
  import.meta.env.VITE_API_BASE_URL || (IS_CAPACITOR_RUNTIME ? CLOUDFLARE_API_ORIGIN : '')
)
  .trim()
  .replace(/\/+$/, '');
const IS_NATIVE_APK = Boolean(API_BASE_URL);
const APK_TOKEN_KEY = 'palucagada_apk_session_token';

function getApkToken() {
  if (!IS_NATIVE_APK) return '';
  try {
    return sessionStorage.getItem(APK_TOKEN_KEY) || '';
  } catch {
    return '';
  }
}

function setApkToken(token) {
  if (!IS_NATIVE_APK) return;
  try {
    if (token) sessionStorage.setItem(APK_TOKEN_KEY, String(token));
    else sessionStorage.removeItem(APK_TOKEN_KEY);
  } catch {
    // Abaikan error storage
  }
}

function buildUrl(path, query) {
  const fullPath = IS_NATIVE_APK && path.startsWith('/') ? `${API_BASE_URL}${path}` : path;
  if (!query || typeof query !== 'object') return fullPath;
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    if (value === undefined || value === null || value === '') continue;
    params.set(key, String(value));
  }
  const qs = params.toString();
  return qs ? `${fullPath}?${qs}` : fullPath;
}

export async function apiRequest(
  path,
  { method = 'GET', body = undefined, query = undefined, suppressUnauthorizedEvent = false } = {}
) {
  const url = buildUrl(path, query);
  const headers = {
    'X-Requested-With': 'palucagada-app',
  };

  if (IS_NATIVE_APK) {
    headers['X-App-Client'] = 'capacitor-apk';
    const token = getApkToken();
    if (token) headers.Authorization = `Bearer ${token}`;
  }

  const init = {
    method,
    credentials: IS_NATIVE_APK ? 'omit' : 'same-origin',
    headers,
  };

  if (body !== undefined) {
    headers['Content-Type'] = 'application/json';
    init.body = JSON.stringify(body);
  }

  try {
    const response = await fetch(url, init);
    let payload = null;
    try {
      payload = await response.json();
    } catch {
      payload = null;
    }

    if (response.status === 401 && !suppressUnauthorizedEvent && typeof window !== 'undefined') {
      setApkToken('');
      clearCache();
      window.dispatchEvent(new CustomEvent(UNAUTHORIZED_EVENT_NAME));
    }

    if (!response.ok) {
      return {
        data: null,
        error: {
          message: payload?.error || `Permintaan gagal (HTTP ${response.status}).`,
          status: response.status,
        },
        status: response.status,
      };
    }

    return { data: payload, error: null, status: response.status };
  } catch (err) {
    return {
      data: null,
      error: {
        message: err?.message || 'Gagal terhubung ke server. Periksa koneksi internet.',
        status: 0,
      },
      status: 0,
    };
  }
}

export const authApi = {
  async getSession() {
    const { data, error } = await apiRequest('/api/auth', {
      suppressUnauthorizedEvent: true,
    });
    if (error) return { user: null, error };
    return { user: data?.user || null, error: null };
  },

  async login(identifier, password) {
    const { data, error, status } = await apiRequest('/api/auth', {
      method: 'POST',
      body: { action: 'login', identifier, password },
      suppressUnauthorizedEvent: true,
    });
    if (error) return { user: null, error, status };
    if (data?.token) setApkToken(data.token);
    clearCache();
    return { user: data?.user || null, error: null, status };
  },

  async changePassword(currentPassword, newPassword, newLoginId = '') {
    const { data, error, status } = await apiRequest('/api/auth', {
      method: 'POST',
      body: {
        action: 'change_password',
        currentPassword,
        newPassword,
        ...(newLoginId ? { newLoginId } : {}),
      },
      suppressUnauthorizedEvent: true,
    });
    if (error) return { user: null, error, status };
    if (data?.token) setApkToken(data.token);
    return { user: data?.user || null, error: null, status };
  },

  async getChangeRequest() {
    const { data, error } = await apiRequest('/api/auth', {
      query: { scope: 'change_request' },
    });
    if (error) return { activeRequest: null, error };
    return { activeRequest: data?.activeRequest || null, error: null };
  },

  async requestAccountChange({ currentPassword, newLoginId, newPassword, catatan }) {
    const { data, error, status } = await apiRequest('/api/auth', {
      method: 'POST',
      body: {
        action: 'request_account_change',
        currentPassword,
        newLoginId,
        newPassword,
        catatan,
      },
      suppressUnauthorizedEvent: true,
    });
    if (error) return { request: null, error, status };
    return { request: data?.request || null, error: null, status };
  },

  async cancelAccountChange() {
    return apiRequest('/api/auth', {
      method: 'POST',
      body: { action: 'cancel_account_change' },
      suppressUnauthorizedEvent: true,
    });
  },

  async verifyAccountChangeOtp(requestId, otpCode) {
    const { data, error, status } = await apiRequest('/api/auth', {
      method: 'POST',
      body: { action: 'verify_account_change_otp', requestId, otpCode },
      suppressUnauthorizedEvent: true,
    });
    if (error) return { user: null, error, status };
    if (data?.token) setApkToken(data.token);
    return { user: data?.user || null, error: null, status };
  },

  async logout() {
    setApkToken('');
    clearCache();
    await apiRequest('/api/auth', {
      method: 'POST',
      body: { action: 'logout' },
      suppressUnauthorizedEvent: true,
    });
  },
};

export function notifyDataChanged(tables = []) {
  const list = Array.isArray(tables) ? tables : [tables];
  invalidateCacheForTables(list);
  if (typeof window === 'undefined') return;
  const detail = { tables: list, at: Date.now() };
  window.dispatchEvent(new CustomEvent(SYNC_EVENT_NAME, { detail }));

  try {
    if (typeof BroadcastChannel !== 'undefined') {
      const channel = new BroadcastChannel(SYNC_CHANNEL_NAME);
      channel.postMessage(detail);
      channel.close();
    }
  } catch {
    // Abaikan jika BroadcastChannel tidak didukung browser
  }
}

export { SYNC_CHANNEL_NAME, SYNC_EVENT_NAME, IS_NATIVE_APK };
