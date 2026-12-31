import { Router } from 'express';
import { allowRoles, verifyJWT } from '../../middleware/auth.js';
import * as requestsController from './requests.controller.js';

const router = Router();

router.get('/public/summary', requestsController.publicSummary);
router.get('/public', requestsController.listPublic);
router.get('/my', verifyJWT, requestsController.listMine);
router.get('/recent', verifyJWT, requestsController.listRecent);
router.get('/my-summary', verifyJWT, requestsController.summary);
router.get('/', verifyJWT, allowRoles('admin', 'volunteer'), requestsController.listAll);
router.post('/', verifyJWT, requestsController.create);

router.patch('/:id/donate', verifyJWT, requestsController.donate);
router.patch('/:id/status', verifyJWT, requestsController.updateStatus);
router.put('/:id', verifyJWT, requestsController.update);
router.patch('/:id', verifyJWT, requestsController.update);
router.delete('/:id', verifyJWT, requestsController.remove);
router.get('/:id', verifyJWT, requestsController.getOne);

export default router;
