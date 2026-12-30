import { ApiError } from '../utils/ApiError.js';

const WRITE_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

/**
 * Lightweight in-memory rate limiter for mutating requests.
 * Keeps memory bounded by pruning expired buckets opportunistically.
 */
export function rateLimit({ windowMs = 60_000, max = 60, onlyWrites = true } = {}) {
  const buckets = new Map();
  let lastPrune = Date.now();

  return function rateLimiter(req, _res, next) {
    if (onlyWrites && !WRITE_METHODS.has(req.method)) return next();

    const now = Date.now();
    if (now - lastPrune > windowMs) {
      for (const [key, bucket] of buckets) {
        if (bucket.resetAt <= now) buckets.delete(key);
      }
      lastPrune = now;
    }

    const ip =
      req.ip ||
      req.headers['x-forwarded-for']?.toString().split(',')[0]?.trim() ||
      req.socket?.remoteAddress ||
      'unknown';
    const key = `${ip}:${req.baseUrl || ''}`;

    let bucket = buckets.get(key);
    if (!bucket || bucket.resetAt <= now) {
      bucket = { count: 0, resetAt: now + windowMs };
      buckets.set(key, bucket);
    }
    bucket.count += 1;

    if (bucket.count > max) {
      const retryAfter = Math.max(1, Math.ceil((bucket.resetAt - now) / 1000));
      return next(
        new ApiError(429, `Too many requests. Please try again in ${retryAfter} seconds.`),
      );
    }
    return next();
  };
}
