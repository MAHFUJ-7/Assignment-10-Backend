import { ObjectId } from 'mongodb';
import { col } from '../../config/db.js';
import { ApiError } from '../../utils/ApiError.js';
import {
  BLOOD_GROUPS,
  REQUEST_STATUSES,
  normalizeRole,
} from '../../utils/constants.js';
import { paginationMeta, parsePagination } from '../../utils/pagination.js';

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

function toObjectId(id) {
  if (!ObjectId.isValid(id)) throw new ApiError(400, 'Invalid donation request id');
  return new ObjectId(id);
}

function requiredText(value, label, min, max) {
  const text = String(value ?? '').trim();
  if (text.length < min || text.length > max) {
    throw new ApiError(400, `${label} must be between ${min} and ${max} characters`);
  }
  return text;
}

function validateRequestPayload(payload = {}) {
  const recipientName = requiredText(payload.recipientName, 'Recipient name', 2, 80);
  const recipientDistrict = requiredText(payload.recipientDistrict, 'Recipient district', 2, 80);
  const recipientUpazila = requiredText(payload.recipientUpazila, 'Recipient upazila', 2, 80);
  const hospitalName = requiredText(payload.hospitalName, 'Hospital name', 2, 140);
  const fullAddress = requiredText(payload.fullAddress, 'Full address', 5, 240);
  const bloodGroup = String(payload.bloodGroup ?? '').trim().toUpperCase();
  const donationDate = String(payload.donationDate ?? '').trim();
  const donationTime = String(payload.donationTime ?? '').trim();
  const requestMessage = requiredText(payload.requestMessage, 'Request message', 10, 1200);

  if (!BLOOD_GROUPS.includes(bloodGroup)) {
    throw new ApiError(400, 'Please select a valid blood group');
  }

  if (!DATE_RE.test(donationDate)) {
    throw new ApiError(400, 'Donation date must be a valid date');
  }
  const parsedDate = new Date(`${donationDate}T00:00:00.000Z`);
  if (Number.isNaN(parsedDate.getTime()) || parsedDate.toISOString().slice(0, 10) !== donationDate) {
    throw new ApiError(400, 'Donation date must be a valid date');
  }

  if (!TIME_RE.test(donationTime)) {
    throw new ApiError(400, 'Donation time must be in HH:mm format');
  }

  return {
    recipientName,
    recipientDistrict,
    recipientUpazila,
    hospitalName,
    fullAddress,
    bloodGroup,
    donationDate,
    donationTime,
    requestMessage,
  };
}

export function serializeRequest(doc) {
  return {
    id: String(doc._id),
    requesterName: doc.requesterName || '',
    requesterEmail: doc.requesterEmail || '',
    recipientName: doc.recipientName || '',
    recipientDistrict: doc.recipientDistrict || '',
    recipientUpazila: doc.recipientUpazila || '',
    hospitalName: doc.hospitalName || '',
    fullAddress: doc.fullAddress || '',
    bloodGroup: doc.bloodGroup || '',
    donationDate: doc.donationDate || '',
    donationTime: doc.donationTime || '',
    requestMessage: doc.requestMessage || '',
    status: doc.status || 'pending',
    donorName: doc.donorName || '',
    donorEmail: doc.donorEmail || '',
    createdAt: doc.createdAt || null,
    updatedAt: doc.updatedAt || null,
  };
}

/**
 * Public projection for `GET /api/donation-requests/public`.
 * Deliberately omits fullAddress, requestMessage, requester and donor details
 * so private data never leaves the server on the unauthenticated endpoint.
 */
export function serializePublicRequest(doc) {
  return {
    id: String(doc._id),
    recipientName: doc.recipientName || '',
    recipientDistrict: doc.recipientDistrict || '',
    recipientUpazila: doc.recipientUpazila || '',
    hospitalName: doc.hospitalName || '',
    bloodGroup: doc.bloodGroup || '',
    donationDate: doc.donationDate || '',
    donationTime: doc.donationTime || '',
    status: doc.status || 'pending',
    createdAt: doc.createdAt || null,
  };
}

function statusFilter(value) {
  const status = String(value || '').trim().toLowerCase();
  if (!status || status === 'all') return null;
  if (!REQUEST_STATUSES.includes(status)) throw new ApiError(400, 'Invalid status filter');
  return status;
}

export async function listPublicRequests(query = {}) {
  const { page, limit, skip } = parsePagination(query, { defaultLimit: 9, maxLimit: 30 });
  const filter = { status: 'pending' };
  const requests = col('donation_requests');

  const [docs, total] = await Promise.all([
    requests
      .find(filter, {
        projection: {
          recipientName: 1,
          recipientDistrict: 1,
          recipientUpazila: 1,
          hospitalName: 1,
          bloodGroup: 1,
          donationDate: 1,
          donationTime: 1,
          status: 1,
          createdAt: 1,
        },
      })
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit)
      .toArray(),
    requests.countDocuments(filter),
  ]);

  return {
    items: docs.map(serializePublicRequest),
    ...paginationMeta(total, page, limit),
  };
}

export async function getPublicRequestSummary() {
  const filter = { status: 'pending' };
  const rows = await col('donation_requests')
    .aggregate([
      { $match: filter },
      { $group: { _id: '$bloodGroup', count: { $sum: 1 } } },
    ])
    .toArray();
  const byBloodGroup = Object.fromEntries(BLOOD_GROUPS.map((group) => [group, 0]));
  let total = 0;
  for (const row of rows) {
    total += row.count;
    if (Object.prototype.hasOwnProperty.call(byBloodGroup, row._id)) {
      byBloodGroup[row._id] = row.count;
    }
  }
  return { total, byBloodGroup };
}

export async function listMyRequests(email, query = {}) {
  const { page, limit, skip } = parsePagination(query, { defaultLimit: 10, maxLimit: 50 });
  const filter = { requesterEmail: String(email).toLowerCase() };
  const status = statusFilter(query.status);
  if (status) filter.status = status;

  const requests = col('donation_requests');
  const [docs, total] = await Promise.all([
    requests.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit).toArray(),
    requests.countDocuments(filter),
  ]);

  return {
    items: docs.map(serializeRequest),
    ...paginationMeta(total, page, limit),
  };
}

export async function getMyRequestSummary(email) {
  const rows = await col('donation_requests')
    .aggregate([
      { $match: { requesterEmail: String(email).toLowerCase() } },
      { $group: { _id: '$status', count: { $sum: 1 } } },
    ])
    .toArray();

  const counts = Object.fromEntries(REQUEST_STATUSES.map((status) => [status, 0]));
  let total = 0;
  for (const row of rows) {
    if (Object.prototype.hasOwnProperty.call(counts, row._id)) counts[row._id] = row.count;
    total += row.count;
  }
  return { total, counts };
}

export async function listRecentRequests(email, query = {}) {
  const requested = Number.parseInt(query.limit, 10);
  const limit = Math.min(10, Math.max(1, Number.isFinite(requested) ? requested : 3));
  const docs = await col('donation_requests')
    .find({ requesterEmail: String(email).toLowerCase() })
    .sort({ createdAt: -1 })
    .limit(limit)
    .toArray();
  return { items: docs.map(serializeRequest) };
}

export async function listAllRequests(query = {}) {
  const { page, limit, skip } = parsePagination(query, { defaultLimit: 10, maxLimit: 50 });
  const filter = {};
  const status = statusFilter(query.status);
  if (status) filter.status = status;

  const search = String(query.search || '').trim();
  if (search) {
    const safe = search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    filter.$or = [
      { recipientName: { $regex: safe, $options: 'i' } },
      { requesterEmail: { $regex: safe, $options: 'i' } },
      { hospitalName: { $regex: safe, $options: 'i' } },
    ];
  }

  const requests = col('donation_requests');
  const [docs, total] = await Promise.all([
    requests.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit).toArray(),
    requests.countDocuments(filter),
  ]);

  return {
    items: docs.map(serializeRequest),
    ...paginationMeta(total, page, limit),
  };
}

export async function getRequestById(id) {
  const doc = await col('donation_requests').findOne({ _id: toObjectId(id) });
  if (!doc) throw new ApiError(404, 'Donation request not found');
  return serializeRequest(doc);
}

export async function createRequest(user, payload = {}) {
  const data = validateRequestPayload(payload);
  const now = new Date();
  const doc = {
    ...data,
    requesterName: user.name,
    requesterEmail: user.email,
    status: 'pending',
    donorName: '',
    donorEmail: '',
    createdAt: now,
    updatedAt: now,
  };

  const result = await col('donation_requests').insertOne(doc);
  return serializeRequest({ ...doc, _id: result.insertedId });
}

export async function updateRequest(id, user, payload = {}) {
  const _id = toObjectId(id);
  const requests = col('donation_requests');
  const existing = await requests.findOne({ _id });
  if (!existing) throw new ApiError(404, 'Donation request not found');

  const isOwner =
    String(existing.requesterEmail).toLowerCase() === String(user.email).toLowerCase();
  if (!isOwner && user.role !== 'admin') {
    throw new ApiError(403, 'Forbidden: you can only edit your own donation requests');
  }

  const data = validateRequestPayload(payload);
  await requests.updateOne({ _id }, { $set: { ...data, updatedAt: new Date() } });
  const updated = await requests.findOne({ _id });
  return serializeRequest(updated);
}

export async function deleteRequest(id, user) {
  const _id = toObjectId(id);
  const requests = col('donation_requests');
  const existing = await requests.findOne({ _id });
  if (!existing) throw new ApiError(404, 'Donation request not found');

  const isOwner =
    String(existing.requesterEmail).toLowerCase() === String(user.email).toLowerCase();
  if (!isOwner && user.role !== 'admin') {
    throw new ApiError(403, 'Forbidden: you can only delete your own donation requests');
  }

  await requests.deleteOne({ _id });
  return { id };
}

export async function donateToRequest(id, user) {
  const _id = toObjectId(id);
  const requests = col('donation_requests');
  const existing = await requests.findOne({ _id });
  if (!existing) throw new ApiError(404, 'Donation request not found');

  if (String(existing.requesterEmail).toLowerCase() === String(user.email).toLowerCase()) {
    throw new ApiError(400, 'You cannot donate to your own request');
  }
  if (existing.status !== 'pending') {
    throw new ApiError(400, 'This request is no longer open for donation');
  }

  const now = new Date();
  const result = await requests.updateOne(
    { _id, status: 'pending' },
    {
      $set: {
        status: 'inprogress',
        donorName: user.name,
        donorEmail: user.email,
        updatedAt: now,
      },
    },
  );

  if (!result.matchedCount) {
    throw new ApiError(409, 'This request is no longer open for donation');
  }

  const updated = await requests.findOne({ _id });
  return serializeRequest(updated);
}

export async function updateRequestStatus(id, user, nextStatusRaw) {
  const nextStatus = String(nextStatusRaw || '').trim().toLowerCase();
  if (!REQUEST_STATUSES.includes(nextStatus)) {
    throw new ApiError(400, 'Status must be pending, inprogress, done, or canceled');
  }

  const _id = toObjectId(id);
  const requests = col('donation_requests');
  const existing = await requests.findOne({ _id });
  if (!existing) throw new ApiError(404, 'Donation request not found');

  const role = normalizeRole(user.role);
  const isOwner =
    String(existing.requesterEmail).toLowerCase() === String(user.email).toLowerCase();

  if (role === 'admin' || role === 'volunteer') {
    // Admins and volunteers can manage any request status.
  } else if (isOwner) {
    const allowed =
      existing.status === 'inprogress' && ['done', 'canceled'].includes(nextStatus);
    if (!allowed) {
      throw new ApiError(
        403,
        'You can only mark an in-progress request as done or canceled',
      );
    }
  } else {
    throw new ApiError(403, 'Forbidden: you cannot change this request status');
  }

  const update = { status: nextStatus, updatedAt: new Date() };
  if (nextStatus === 'pending') {
    update.donorName = '';
    update.donorEmail = '';
  }

  await requests.updateOne({ _id }, { $set: update });
  const updated = await requests.findOne({ _id });
  return serializeRequest(updated);
}
