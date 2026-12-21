import { setRuntimeEnv } from './runtimeEnv.js';
import healthHandler from '../api/health.js';
import authHandler from '../api/auth.js';
import statsHandler from '../api/stats.js';
import unitsHandler from '../api/units.js';
import soHandler from '../api/so.js';
import supervisorHandler from '../api/supervisor.js';

const ROUTES = {
  '/api/health': healthHandler,
  '/api/auth': authHandler,
  '/api/stats': statsHandler,
  '/api/units': unitsHandler,
  '/api/so': soHandler,
  '/api/supervisor': supervisorHandler,
};

const SECURITY_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Permissions-Policy': 'camera=(self), microphone=(), geolocation=(), payment=(), usb=()',
  'Strict-Transport-Security': 'max-age=63072000; includeSubDomains; preload',
  'Content-Security-Policy':
    "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com data:; img-src 'self' data: blob:; media-src 'self' blob:; connect-src 'self'; worker-src 'self' blob:; manifest-src 'self'; frame-ancestors 'none'; base-uri 'self'; object-src 'none'",
};

const ALLOWED_NATIVE_ORIGINS = new Set([
  'https://localhost',
  'http://localhost',
  'capacitor://localhost',
]);

function applyCorsHeaders(headers, origin) {
  if (!origin || !ALLOWED_NATIVE_ORIGINS.has(origin)) return;
  headers.set('Access-Control-Allow-Origin', origin);
  headers.set('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  headers.set(
    'Access-Control-Allow-Headers',
    'Content-Type, X-Requested-With, Authorization, X-App-Client'
  );
  headers.set('Access-Control-Max-Age', '86400');
  headers.set('Vary', 'Origin');
}

function applySecurityHeaders(headers) {
  for (const [key, value] of Object.entries(SECURITY_HEADERS)) {
    if (!headers.has(key)) {
      headers.set(key, value);
    }
  }
}

async function runNodeHandler(handler, request, url) {
  const headers = {};
  request.headers.forEach((value, key) => {
    headers[key.toLowerCase()] = value;
  });

  if (!headers['x-forwarded-proto']) {
    headers['x-forwarded-proto'] = url.protocol.replace(':', '');
  }
  if (!headers['x-forwarded-host']) {
    headers['x-forwarded-host'] = url.host;
  }
  if (!headers['x-forwarded-for'] && headers['cf-connecting-ip']) {
    headers['x-forwarded-for'] = headers['cf-connecting-ip'];
  }

  let rawBody;
  if (request.method !== 'GET' && request.method !== 'HEAD' && request.method !== 'OPTIONS') {
    rawBody = await request.text();
  }

  const req = {
    method: request.method,
    url: `${url.pathname}${url.search}`,
    headers,
    body: rawBody,
    socket: {
      remoteAddress: headers['cf-connecting-ip'] || 'unknown',
      encrypted: url.protocol === 'https:',
    },
  };

  const resHeaders = new Headers();
  let statusCode = 200;
  let responseBody = '';
  let ended = false;

  const res = {
    get statusCode() {
      return statusCode;
    },
    set statusCode(code) {
      statusCode = Number(code) || 200;
    },
    setHeader(name, value) {
      if (name.toLowerCase() === 'set-cookie') {
        if (Array.isArray(value)) {
          for (const v of value) resHeaders.append('Set-Cookie', String(v));
        } else {
          resHeaders.append('Set-Cookie', String(value));
        }
        return;
      }
      resHeaders.set(name, Array.isArray(value) ? value.join(', ') : String(value));
    },
    getHeader(name) {
      return resHeaders.get(name);
    },
    end(chunk = '') {
      if (chunk !== undefined && chunk !== null) {
        responseBody = typeof chunk === 'string' ? chunk : String(chunk);
      }
      ended = true;
    },
  };

  await handler(req, res);
  if (!ended && !resHeaders.has('Content-Type')) {
    resHeaders.set('Content-Type', 'application/json; charset=utf-8');
  }
  applySecurityHeaders(resHeaders);
  return new Response(responseBody, { status: statusCode, headers: resHeaders });
}

export default {
  async fetch(request, env) {
    setRuntimeEnv(env);

    const url = new URL(request.url);
    const origin = request.headers.get('origin') || '';

    if (request.method === 'OPTIONS' && url.pathname.startsWith('/api/')) {
      const headers = new Headers();
      applyCorsHeaders(headers, origin);
      applySecurityHeaders(headers);
      return new Response(null, { status: 204, headers });
    }

    const handler = ROUTES[url.pathname];

    if (handler) {
      try {
        const resp = await runNodeHandler(handler, request, url);
        if (origin && ALLOWED_NATIVE_ORIGINS.has(origin)) {
          const nextHeaders = new Headers(resp.headers);
          applyCorsHeaders(nextHeaders, origin);
          return new Response(resp.body, { status: resp.status, headers: nextHeaders });
        }
        return resp;
      } catch (err) {
        const headers = new Headers({
          'Content-Type': 'application/json; charset=utf-8',
          'Cache-Control': 'no-store',
        });
        applyCorsHeaders(headers, origin);
        applySecurityHeaders(headers);
        return new Response(
          JSON.stringify({ error: err?.message || 'Internal server error.' }),
          { status: 500, headers }
        );
      }
    }

    if (url.pathname.startsWith('/api/')) {
      const headers = new Headers({
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-store',
      });
      applySecurityHeaders(headers);
      return new Response(JSON.stringify({ error: 'Endpoint API tidak ditemukan.' }), {
        status: 404,
        headers,
      });
    }

    const assetResponse = await env.ASSETS.fetch(request);
    const nextHeaders = new Headers(assetResponse.headers);
    if (url.pathname === '/ota-manifest.json' || url.pathname === '/index.html') {
      nextHeaders.set('Cache-Control', 'no-store');
    }
    applySecurityHeaders(nextHeaders);
    return new Response(assetResponse.body, {
      status: assetResponse.status,
      statusText: assetResponse.statusText,
      headers: nextHeaders,
    });
  },
};
