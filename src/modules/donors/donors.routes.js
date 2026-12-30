import { Router } from 'express';
import { asyncHandler } from '../../utils/ApiError.js';
import { searchDonors } from './donors.service.js';

const router = Router();

router.get(
  '/search',
  asyncHandler(async (req, res) => {
    const items = await searchDonors(req.query);
    res.json({ items, total: items.length });
  }),
);

export default router;
