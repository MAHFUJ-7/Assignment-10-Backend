import { Router } from 'express';
import { allowRoles, verifyJWT } from '../../middleware/auth.js';
import * as usersController from './users.controller.js';

const router = Router();

router.get('/me', verifyJWT, usersController.getMe);
router.patch('/me', verifyJWT, usersController.updateMe);

router.get('/', verifyJWT, allowRoles('admin'), usersController.listUsers);
router.patch('/:id/status', verifyJWT, allowRoles('admin'), usersController.updateUserStatus);
router.patch('/:id/role', verifyJWT, allowRoles('admin'), usersController.updateUserRole);

export default router;
