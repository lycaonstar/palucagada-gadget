import { loadEnv } from './loadEnv.js';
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

export function devApiPlugin() {
  return {
    name: 'cees-dev-api',
    configureServer(server) {
      loadEnv();
      server.middlewares.use(async (req, res, next) => {
        const rawUrl = req.url || '/';
        const pathname = rawUrl.split('?')[0];
        const handler = ROUTES[pathname];
        if (!handler) {
          return next();
        }
        try {
          await handler(req, res);
        } catch (err) {
          if (!res.headersSent) {
            res.statusCode = 500;
            res.setHeader('Content-Type', 'application/json; charset=utf-8');
            res.end(JSON.stringify({ error: err?.message || 'Internal server error' }));
          }
        }
      });
    },
  };
}
