// Selected Outlook messages are analyzed in memory only; no mailbox sync or
// Outlook access token is required. The parent router requires a session.
import { Router } from 'express';
import { z } from 'zod';
import { validate } from '../middleware/validate.js';
import { aiLimiter } from '../middleware/rateLimit.js';
import { asyncHandler } from '../lib/errors.js';
import aiService from '../services/ai/aiService.js';
import { REPLY_TONES } from '../config/constants.js';

const router = Router();
router.use(aiLimiter);
const message = z.object({
  subject: z.string().max(500),
  sender: z.string().max(500),
  senderName: z.string().max(500).optional(),
  body: z.string().max(50000),
  receivedAt: z.string().datetime().optional(),
  hasAttachments: z.boolean().optional(),
}).strict();
const schema = z.object({ body: z.object({ message, tone: z.enum(REPLY_TONES).optional() }).strict() });

router.post('/analyze', validate(schema), asyncHandler(async (req, res) => {
  const result = await aiService.analyzeEmail(req.body.message);
  res.set('Cache-Control', 'no-store').json(result);
}));
router.post('/reply', validate(schema), asyncHandler(async (req, res) => {
  const result = await aiService.generateReply(req.body.message, { tone: req.body.tone || 'PROFESSIONAL' });
  res.set('Cache-Control', 'no-store').json({ ...result, sent: false });
}));

export default router;
