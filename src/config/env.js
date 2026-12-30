import dotenv from 'dotenv';

dotenv.config();

function parseOrigins(value, fallback = []) {
  const list = String(value || '')
    .split(',')
    .map((origin) => origin.trim().replace(/\/+$/, ''))
    .filter(Boolean);
  return list.length ? list : fallback;
}

export const env = {
  port: Number(process.env.PORT) || 5000,
  nodeEnv: process.env.NODE_ENV || 'development',
  isProduction: process.env.NODE_ENV === 'production',
  mongoUri: process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017',
  dbName: process.env.DB_NAME || 'hemora',
  clientUrls: parseOrigins(process.env.CLIENT_URL, [
    'http://localhost:3000',
    'http://localhost:3100',
  ]),
  jwtSecret: process.env.JWT_SECRET || 'hemora-dev-jwt-secret-change-in-production',
  jwtIssuer: process.env.JWT_ISSUER || 'hemora:auth',
  jwtAudience: process.env.JWT_AUDIENCE || 'hemora:api',
  stripeSecretKey: process.env.STRIPE_SECRET_KEY || '',
  stripeWebhookSecret: process.env.STRIPE_WEBHOOK_SECRET || '',
  stripeCurrency: (process.env.STRIPE_CURRENCY || 'bdt').toLowerCase(),
};

export const primaryClientUrl = env.clientUrls[0];
