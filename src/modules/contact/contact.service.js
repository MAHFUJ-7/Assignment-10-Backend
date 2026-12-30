import { ObjectId } from 'mongodb';
import { col } from '../../config/db.js';
import { ApiError } from '../../utils/ApiError.js';
import { EMAIL_REGEX } from '../../utils/constants.js';
import { paginationMeta, parsePagination } from '../../utils/pagination.js';

function clean(value, max) {
  return String(value ?? '').trim().slice(0, max);
}

export async function createContactMessage(payload = {}) {
  const name = clean(payload.name, 80);
  const email = clean(payload.email, 120).toLowerCase();
  const subject = clean(payload.subject, 140) || 'General enquiry';
  const phone = clean(payload.phone, 30);
  const message = clean(payload.message, 1600);

  if (name.length < 2) throw new ApiError(400, 'Please enter your full name');
  if (!EMAIL_REGEX.test(email)) throw new ApiError(400, 'Please enter a valid email address');
  if (message.length < 10) {
    throw new ApiError(400, 'Message must be at least 10 characters long');
  }

  const doc = {
    name,
    email,
    subject,
    phone,
    message,
    createdAt: new Date(),
  };
  const result = await col('contact_messages').insertOne(doc);
  return { id: String(result.insertedId), ...doc };
}

export async function listContactMessages(query = {}) {
  const { page, limit, skip } = parsePagination(query, { defaultLimit: 10, maxLimit: 50 });
  const messages = col('contact_messages');
  const [docs, total] = await Promise.all([
    messages.find({}).sort({ createdAt: -1 }).skip(skip).limit(limit).toArray(),
    messages.countDocuments({}),
  ]);

  return {
    items: docs.map((doc) => ({
      id: String(doc._id),
      name: doc.name || '',
      email: doc.email || '',
      subject: doc.subject || '',
      phone: doc.phone || '',
      message: doc.message || '',
      createdAt: doc.createdAt || null,
    })),
    ...paginationMeta(total, page, limit),
  };
}

export async function deleteContactMessage(id) {
  if (!ObjectId.isValid(id)) throw new ApiError(400, 'Invalid message id');
  const result = await col('contact_messages').deleteOne({ _id: new ObjectId(id) });
  if (!result.deletedCount) throw new ApiError(404, 'Message not found');
  return { id };
}
