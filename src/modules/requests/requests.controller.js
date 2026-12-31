import { asyncHandler } from '../../utils/ApiError.js';
import * as requestsService from './requests.service.js';

export const listPublic = asyncHandler(async (req, res) => {
  res.json(await requestsService.listPublicRequests(req.query));
});

export const publicSummary = asyncHandler(async (_req, res) => {
  res.json(await requestsService.getPublicRequestSummary());
});

export const listMine = asyncHandler(async (req, res) => {
  res.json(await requestsService.listMyRequests(req.user.email, req.query));
});

export const summary = asyncHandler(async (req, res) => {
  res.json(await requestsService.getMyRequestSummary(req.user.email));
});

export const listRecent = asyncHandler(async (req, res) => {
  res.json(await requestsService.listRecentRequests(req.user.email, req.query));
});

export const listAll = asyncHandler(async (req, res) => {
  res.json(await requestsService.listAllRequests(req.query));
});

export const getOne = asyncHandler(async (req, res) => {
  const request = await requestsService.getRequestById(req.params.id);
  res.json({ request });
});

export const create = asyncHandler(async (req, res) => {
  const request = await requestsService.createRequest(req.user, req.body || {});
  res.status(201).json({ message: 'Donation request created successfully', request });
});

export const update = asyncHandler(async (req, res) => {
  const request = await requestsService.updateRequest(req.params.id, req.user, req.body || {});
  res.json({ message: 'Donation request updated successfully', request });
});

export const remove = asyncHandler(async (req, res) => {
  const result = await requestsService.deleteRequest(req.params.id, req.user);
  res.json({ message: 'Donation request deleted successfully', ...result });
});

export const donate = asyncHandler(async (req, res) => {
  const request = await requestsService.donateToRequest(req.params.id, req.user);
  res.json({ message: 'Thank you! The request is now in progress.', request });
});

export const updateStatus = asyncHandler(async (req, res) => {
  const request = await requestsService.updateRequestStatus(
    req.params.id,
    req.user,
    req.body?.status,
  );
  res.json({ message: `Request status updated to ${request.status}`, request });
});
