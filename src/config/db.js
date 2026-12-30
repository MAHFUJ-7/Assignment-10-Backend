import { MongoClient } from 'mongodb';
import { env } from './env.js';

const client = new MongoClient(env.mongoUri, {
  serverSelectionTimeoutMS: 10000,
});

let database = null;

async function ensureIndexes(db) {
  await db.collection('donation_requests').createIndex({ requesterEmail: 1, createdAt: -1 });
  await db.collection('donation_requests').createIndex({ status: 1, createdAt: -1 });
  await db
    .collection('donation_requests')
    .createIndex({ bloodGroup: 1, recipientDistrict: 1, recipientUpazila: 1 });

  await db.collection('funds').createIndex({ userEmail: 1, createdAt: -1 });
  await db.collection('funds').createIndex({ paymentStatus: 1, createdAt: -1 });
  await db
    .collection('funds')
    .createIndex({ stripeSessionId: 1 }, { unique: true, sparse: true });

  await db.collection('contact_messages').createIndex({ createdAt: -1 });

  await db.collection('users').createIndex({ role: 1, status: 1 });
  await db
    .collection('users')
    .createIndex({ bloodGroup: 1, district: 1, upazila: 1 });
}

export async function connectToMongoDB() {
  if (database) return database;

  await client.connect();
  const db = client.db(env.dbName);
  await ensureIndexes(db);
  database = db;
  console.log(`Connected to MongoDB database: ${env.dbName}`);
  return database;
}

export function getDB() {
  if (!database) {
    const error = new Error('Database is not connected');
    error.status = 503;
    throw error;
  }
  return database;
}

export function col(name) {
  return getDB().collection(name);
}

export async function closeMongoDB() {
  await client.close();
  database = null;
}
