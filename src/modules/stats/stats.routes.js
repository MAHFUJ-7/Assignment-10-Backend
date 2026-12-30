import { Router } from 'express';
import { allowRoles, verifyJWT } from '../../middleware/auth.js';
import { asyncHandler } from '../../utils/ApiError.js';
import { getDashboardStats } from './stats.service.js';

const router = Router();

router.get(
  '/',
  verifyJWT,
  allowRoles('admin', 'volunteer'),
  asyncHandler(async (_req, res) => {
    res.json(await getDashboardStats());
  }),
);

export default router;
