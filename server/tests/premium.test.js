import { describe, it, expect, vi } from 'vitest';
import express from 'express';
import request from 'supertest';
import { hasPremium, requirePremium } from '../src/lib/premium.js';
import { errorHandler } from '../src/middleware/errorHandler.js';

describe('premium entitlement', () => {
  it('fails closed for missing, invalid and expired dates', () => {
    const now = new Date('2026-01-01T00:00:00Z');
    for (const user of [null, {}, { premiumExpiresAt: 'bad' }, { premiumExpiresAt: now }]) expect(hasPremium(user, now)).toBe(false);
    expect(hasPremium({ premiumExpiresAt: '2026-01-01T00:00:01Z' }, now)).toBe(true);
  });
  it('denies free users before the handler and accepts active users', async () => {
    const handler = vi.fn((_req, res) => res.sendStatus(204));
    const app = express();
    app.use((req, _res, next) => { req.user = req.get('active') ? { premiumExpiresAt: '2099-01-01' } : {}; next(); });
    app.post('/premium', requirePremium, handler);
    app.use(errorHandler);
    const denied = await request(app).post('/premium');
    expect(denied.status).toBe(402);
    expect(handler).not.toHaveBeenCalled();
    expect((await request(app).post('/premium').set('active', 'yes')).status).toBe(204);
  });
});
