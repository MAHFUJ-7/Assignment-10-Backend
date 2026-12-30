import express from 'express';
import cors from 'cors';
import { env } from './config/env.js';
import usersRoutes from './modules/users/users.routes.js';
import donorsRoutes from './modules/donors/donors.routes.js';
import requestsRoutes from './modules/requests/requests.routes.js';
import fundsRoutes from './modules/funds/funds.routes.js';
import statsRoutes from './modules/stats/stats.routes.js';
import contactRoutes from './modules/contact/contact.routes.js';
import * as fundsController from './modules/funds/funds.controller.js';
import { rateLimit } from './middleware/rateLimit.js';
import { errorHandler, notFound } from './middleware/error.js';

const app = express();

app.set('trust proxy', 1);

function isAllowedOrigin(origin) {
  if (!origin) return true;
  const clean = origin.replace(/\/+$/, '');
  if (env.clientUrls.includes(clean)) return true;
  if (!env.isProduction && /^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(clean)) return true;
  return false;
}

app.use(
  cors({
    origin(origin, callback) {
      return callback(null, isAllowedOrigin(origin));
    },
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization'],
  }),
);

if (!env.isProduction) {
  app.use((req, res, next) => {
    const start = Date.now();
    res.on('finish', () => {
      if (req.path !== '/health') {
        console.log(`${req.method} ${req.originalUrl} -> ${res.statusCode} (${Date.now() - start}ms)`);
      }
    });
    next();
  });
}

// Stripe needs the raw request body for signature verification, so register this before express.json().
app.post(
  '/api/funds/webhook',
  express.raw({ type: 'application/json' }),
  fundsController.webhook,
);

app.use(express.json({ limit: '4mb' }));
app.use(express.urlencoded({ extended: true, limit: '1mb' }));

app.get('/', (_req, res) => {
  res.json({
    name: 'Hemora Blood Donation API',
    status: 'ok',
    health: '/health',
  });
});

app.get('/health', (_req, res) => {
  res.json({ ok: true, service: 'hemora-api', time: new Date().toISOString() });
});

app.use('/api', rateLimit({ windowMs: 60_000, max: 180 }));

app.use('/api/users', usersRoutes);
app.use('/api/donors', donorsRoutes);
app.use('/api/donation-requests', requestsRoutes);
app.use('/api/funds', fundsRoutes);
app.use('/api/stats', statsRoutes);
app.use('/api/contact', contactRoutes);

app.use(notFound);
app.use(errorHandler);

export default app;
