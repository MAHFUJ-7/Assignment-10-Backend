import { ObjectId } from 'mongodb';
import { col } from '../../config/db.js';
import { ApiError } from '../../utils/ApiError.js';
import {
  BLOOD_GROUPS,
  USER_STATUSES,
  normalizeRole,
} from '../../utils/constants.js';
import { paginationMeta, parsePagination } from '../../utils/pagination.js';

export function sanitizeUser(user) {
  return {
    id: String(user._id),
    name: user.name || '',
    email: user.email || '',
    image: user.image || '',
    role: normalizeRole(user.role),
    status: user.status || 'active',
    bloodGroup: user.bloodGroup || '',
    district: user.district || '',
    upazila: user.upazila || '',
    createdAt: user.createdAt || null,
    updatedAt: user.updatedAt || null,
  };
}

function toObjectId(id, label = 'user') {
  if (!ObjectId.isValid(id)) throw new ApiError(400, `Invalid ${label} id`);
  return new ObjectId(id);
}

export async function getMe(email) {
  const user = await col('users').findOne({ email: String(email).toLowerCase() });
  if (!user) throw new ApiError(404, 'User not found');
  return sanitizeUser(user);
}

export async function updateMe(email, payload = {}) {
  const updates = {};

  if (Object.prototype.hasOwnProperty.call(payload, 'name')) {
    const name = String(payload.name ?? '').trim();
    if (name.length < 2 || name.length > 80) {
      throw new ApiError(400, 'Name must be between 2 and 80 characters');
    }
    updates.name = name;
  }

  if (Object.prototype.hasOwnProperty.call(payload, 'image')) {
    const image = String(payload.image ?? '').trim();
    const isUrl = /^https?:\/\//i.test(image);
    const isDataImage = /^data:image\/(png|jpe?g|webp|gif|svg\+xml);base64,/i.test(image);
    if (image && !isUrl && !isDataImage) {
      throw new ApiError(400, 'Avatar must be a valid image URL');
    }
    if (image.length > 2_500_000) {
      throw new ApiError(400, 'Avatar image is too large');
    }
    updates.image = image;
  }

  if (Object.prototype.hasOwnProperty.call(payload, 'bloodGroup')) {
    const bloodGroup = String(payload.bloodGroup ?? '').trim().toUpperCase();
    if (!BLOOD_GROUPS.includes(bloodGroup)) {
      throw new ApiError(400, 'Invalid blood group');
    }
    updates.bloodGroup = bloodGroup;
  }

  for (const field of ['district', 'upazila']) {
    if (Object.prototype.hasOwnProperty.call(payload, field)) {
      const value = String(payload[field] ?? '').trim();
      if (!value || value.length > 80) {
        throw new ApiError(400, `${field === 'district' ? 'District' : 'Upazila'} is required`);
      }
      updates[field] = value;
    }
  }

  if (!Object.keys(updates).length) {
    throw new ApiError(400, 'No editable profile fields were provided');
  }

  const users = col('users');
  const existing = await users.findOne({ email: String(email).toLowerCase() });
  if (!existing) throw new ApiError(404, 'User not found');

  updates.updatedAt = new Date();
  await users.updateOne({ _id: existing._id }, { $set: updates });
  const updated = await users.findOne({ _id: existing._id });
  return sanitizeUser(updated);
}

export async function listUsers(query = {}) {
  const { page, limit, skip } = parsePagination(query, { defaultLimit: 10, maxLimit: 50 });
  const filter = {};

  const status = String(query.status || '').trim().toLowerCase();
  if (status && status !== 'all') {
    if (!USER_STATUSES.includes(status)) throw new ApiError(400, 'Invalid status filter');
    filter.status = status;
  }

  const search = String(query.search || '').trim();
  if (search) {
    const safe = search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    filter.$or = [
      { name: { $regex: safe, $options: 'i' } },
      { email: { $regex: safe, $options: 'i' } },
    ];
  }

  const users = col('users');
  const [items, total] = await Promise.all([
    users.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit).toArray(),
    users.countDocuments(filter),
  ]);

  return {
    items: items.map(sanitizeUser),
    ...paginationMeta(total, page, limit),
  };
}

export async function setUserStatus(adminEmail, userId, nextStatus) {
  if (!USER_STATUSES.includes(nextStatus)) {
    throw new ApiError(400, 'Status must be active or blocked');
  }

  const _id = toObjectId(userId);
  const users = col('users');
  const target = await users.findOne({ _id });
  if (!target) throw new ApiError(404, 'User not found');

  if (
    String(target.email).toLowerCase() === String(adminEmail).toLowerCase() &&
    nextStatus === 'blocked'
  ) {
    throw new ApiError(400, 'You cannot block your own account');
  }

  await users.updateOne({ _id }, { $set: { status: nextStatus, updatedAt: new Date() } });

  if (nextStatus === 'blocked') {
    try {
      await col('sessions').deleteMany({
        userId: { $in: [target._id, String(target._id)] },
      });
    } catch {
      // Sessions are optional during local setups; middleware still blocks API access.
    }
  }

  const updated = await users.findOne({ _id });
  return sanitizeUser(updated);
}

export async function setUserRole(adminEmail, userId, nextRole) {
  if (!['volunteer', 'admin'].includes(nextRole)) {
    throw new ApiError(400, 'Role can only be promoted to volunteer or admin');
  }

  const _id = toObjectId(userId);
  const users = col('users');
  const target = await users.findOne({ _id });
  if (!target) throw new ApiError(404, 'User not found');

  if (String(target.email).toLowerCase() === String(adminEmail).toLowerCase()) {
    throw new ApiError(400, 'You cannot change your own role');
  }

  const current = normalizeRole(target.role);

  if (current === 'admin') {
    throw new ApiError(400, 'Admin role cannot be changed');
  }
  if (current === nextRole) {
    throw new ApiError(400, `User is already a ${nextRole}`);
  }
  if (nextRole === 'volunteer' && current !== 'donor') {
    throw new ApiError(400, 'Only donors can be promoted to volunteer');
  }

  await users.updateOne({ _id }, { $set: { role: nextRole, updatedAt: new Date() } });
  const updated = await users.findOne({ _id });
  return sanitizeUser(updated);
}
