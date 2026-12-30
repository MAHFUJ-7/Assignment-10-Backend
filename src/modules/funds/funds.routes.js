import { Router } from 'express';
import { verifyJWT } from '../../middleware/auth.js';
import * as fundsController from './funds.controller.js';

const router = Router();

router.get('/', verifyJWT, fundsController.list);
router.post('/checkout', verifyJWT, fundsController.checkout);
router.post('/confirm', verifyJWT, fundsController.confirm);
router.post('/sandbox-confirm', verifyJWT, fundsController.sandboxConfirm);
router.get('/:id', verifyJWT, fundsController.getOne);

export default router;
