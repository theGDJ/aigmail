import crypto from 'node:crypto';
import jwt from 'jsonwebtoken';
import { env } from '../config/env.js';
import prisma from './prisma.js';
import { requirePremium } from './premium.js';
import { unauthorized } from './errors.js';

// Separate signing key prevents pane tokens from being used as session cookies.
const key = crypto.createHmac('sha256', env.SESSION_SECRET).update('outlook-pane-token-v1').digest();
export const issueOutlookToken = (userId, sessionVersion = 0) => jwt.sign({ sub: userId, sv: sessionVersion, scope: 'outlook:analyze' }, key, { expiresIn: '15m', algorithm: 'HS256' });
export const requireOutlookToken = async (req, res, next) => {
  try {
    const match = /^Bearer (\S+)$/.exec(req.get('authorization') || '');
    if (!match) throw new Error('missing token');
    const payload = jwt.verify(match[1], key, { algorithms: ['HS256'] });
    if (!payload.sub || payload.scope !== 'outlook:analyze') throw new Error('invalid scope');
    const user = await prisma.user.findUnique({ where: { id: payload.sub } });
    if (!user || (user.sessionVersion ?? 0) !== (payload.sv ?? 0)) throw new Error('revoked');
    req.outlookUserId = payload.sub;
    req.user = user;
    return requirePremium(req, res, next);
  } catch { next(unauthorized('Outlook session expired. Sign in again.')); }
};
