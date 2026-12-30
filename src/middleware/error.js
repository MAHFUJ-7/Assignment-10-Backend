import { env } from '../config/env.js';

export function notFound(req, res) {
  res.status(404).json({
    message: `Route not found: ${req.method} ${req.originalUrl}`,
  });
}

export function errorHandler(error, req, res, _next) {
  if (res.headersSent) return;

  let status = Number(error?.status) || 500;
  let message = error?.message || 'Internal server error';

  if (error?.name === 'BSONError' || error?.name === 'CastError') {
    status = 400;
    message = 'Invalid identifier';
  }

  if (error?.code === 11000) {
    status = 409;
    message = 'A record with these details already exists';
  }

  if (status >= 500) {
    console.error(`[${req.method} ${req.originalUrl}]`, error);
    if (env.isProduction) message = 'Internal server error';
  }

  res.status(status).json({ message });
}
