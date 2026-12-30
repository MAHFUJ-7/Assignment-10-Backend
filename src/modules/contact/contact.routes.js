import { Router } from 'express';
import { allowRoles, verifyJWT } from '../../middleware/auth.js';
import { asyncHandler } from '../../utils/ApiError.js';
import * as contactService from './contact.service.js';

const router = Router();

router.post(
  '/',
  asyncHandler(async (req, res) => {
    const message = await contactService.createContactMessage(req.body || {});
    res.status(201).json({
      message: 'Thanks for reaching out! Our team will get back to you soon.',
      contact: message,
    });
  }),
);

router.get(
  '/',
  verifyJWT,
  allowRoles('admin'),
  asyncHandler(async (req, res) => {
    res.json(await contactService.listContactMessages(req.query));
  }),
);

router.delete(
  '/:id',
  verifyJWT,
  allowRoles('admin'),
  asyncHandler(async (req, res) => {
    const result = await contactService.deleteContactMessage(req.params.id);
    res.json({ message: 'Message deleted successfully', ...result });
  }),
);

export default router;
