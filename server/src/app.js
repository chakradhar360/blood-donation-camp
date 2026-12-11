import express from 'express';
import cors from 'cors';
import cookieParser from 'cookie-parser';
import mongoose from 'mongoose';
import authRoutes from './routes/auth.js';
import campRoutes from './routes/camps.js';
import bookingRoutes from './routes/bookings.js';
import deskRoutes from './routes/desk.js';

function getAllowedOrigins() {
  const raw = process.env.CLIENT_ORIGIN || 'http://localhost:5173';
  return raw
    .split(',')
    .map((s) => s.trim().replace(/\/+$/, ''))
    .filter(Boolean);
}

export function createApp() {
  const app = express();

  // Trust Render / reverse-proxy headers (X-Forwarded-Proto, X-Forwarded-For)
  app.set('trust proxy', 1);

  const allowedOrigins = getAllowedOrigins();

  app.use(
    cors({
      origin(origin, callback) {
        // Allow non-browser / same-origin requests without an Origin header (e.g. health checks)
        if (!origin) return callback(null, true);
        const normalized = origin.replace(/\/+$/, '');
        if (allowedOrigins.includes(normalized)) {
          return callback(null, true);
        }
        return callback(new Error(`Origin ${origin} not allowed by CORS`));
      },
      credentials: true,
    })
  );

  // Lightweight CSRF defense-in-depth for cross-site cookies on state-changing requests
  app.use((req, res, next) => {
    if (
      process.env.NODE_ENV === 'production' &&
      !['GET', 'HEAD', 'OPTIONS'].includes(req.method) &&
      req.headers.origin
    ) {
      const normalized = req.headers.origin.replace(/\/+$/, '');
      if (!allowedOrigins.includes(normalized)) {
        return res.status(403).json({ error: 'CSRF origin check failed' });
      }
    }
    next();
  });

  app.use(express.json({ limit: '1mb' }));
  app.use(cookieParser());

  app.get('/api/health', (_req, res) => {
    const dbConnected = mongoose.connection.readyState === 1;
    res.status(dbConnected ? 200 : 503).json({
      ok: dbConnected,
      db: dbConnected ? 'connected' : 'disconnected',
      time: new Date().toISOString(),
    });
  });

  app.use('/api/auth', authRoutes);
  app.use('/api/camps', campRoutes);
  app.use('/api/bookings', bookingRoutes);
  app.use('/api/desk', deskRoutes);

  app.use((err, _req, res, _next) => {
    console.error(err);
    const status = err.status || 500;
    res.status(status).json({
      error: err.message || 'Internal server error',
    });
  });

  return app;
}
