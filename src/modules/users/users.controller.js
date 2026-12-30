import { asyncHandler } from '../../utils/ApiError.js';
import * as usersService from './users.service.js';

export const getMe = asyncHandler(async (req, res) => {
  const user = await usersService.getMe(req.user.email);
  res.json({ user });
});

export const updateMe = asyncHandler(async (req, res) => {
  const user = await usersService.updateMe(req.user.email, req.body || {});
  res.json({ message: 'Profile updated successfully', user });
});

export const listUsers = asyncHandler(async (req, res) => {
  const result = await usersService.listUsers(req.query);
  res.json(result);
});

export const updateUserStatus = asyncHandler(async (req, res) => {
  const user = await usersService.setUserStatus(
    req.user.email,
    req.params.id,
    req.body?.status,
  );
  res.json({ message: `User ${user.status === 'blocked' ? 'blocked' : 'unblocked'} successfully`, user });
});

export const updateUserRole = asyncHandler(async (req, res) => {
  const user = await usersService.setUserRole(req.user.email, req.params.id, req.body?.role);
  res.json({ message: `User promoted to ${user.role} successfully`, user });
});
