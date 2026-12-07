import { Router } from 'express';
import { z } from 'zod';
import { validate } from '../middleware/validate.js';
import { asyncHandler } from '../lib/errors.js';
import { MAX_VIP_CONTACTS } from '../config/constants.js';
import * as vipService from '../services/vipService.js';
import * as pinService from '../services/pinService.js';

const router = Router();
const id = z.object({ params: z.object({ id: z.string().min(1) }) });
router.get('/contacts', asyncHandler(async (req, res) => res.json({ contacts: await vipService.listVips(req.user.id), max: MAX_VIP_CONTACTS })));
router.post('/contacts', validate(z.object({ body: z.object({ email: z.string().trim().email().max(254) }) })), asyncHandler(async (req, res) => res.status(201).json({ contact: await vipService.addVip(req.user.id, req.body.email) })));
router.delete('/contacts/:id', validate(id), asyncHandler(async (req, res) => res.json(await vipService.removeVip(req.user.id, req.params.id))));
router.get('/pins', asyncHandler(async (req, res) => res.json({ items: await pinService.listPins(req.user.id) })));
router.post('/pins/:id', validate(id), asyncHandler(async (req, res) => res.json(await pinService.pinEmail(req.user.id, req.params.id))));
router.post('/pins/:id/view', validate(id), asyncHandler(async (req, res) => res.json(await pinService.viewPin(req.user.id, req.params.id))));
router.delete('/pins/:id', validate(id), asyncHandler(async (req, res) => res.json(await pinService.unpinEmail(req.user.id, req.params.id))));
export default router;
