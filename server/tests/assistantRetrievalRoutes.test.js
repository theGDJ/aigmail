import { describe, it, expect, vi } from 'vitest';
import express from 'express';
import cookieParser from 'cookie-parser';
import request from 'supertest';
import { signSession } from '../src/lib/session.js';
import { errorHandler } from '../src/middleware/errorHandler.js';
const mocks = vi.hoisted(() => ({
  retrieve: vi.fn(async (userId) => ({ kind: 'general', userId })),
  db: { user: { findUnique: vi.fn(async ({ where }) => ({ id: where.id, premiumExpiresAt: new Date('2099-01-01') })) } },
}));
vi.mock('../src/lib/prisma.js', () => ({ default: mocks.db }));
vi.mock('../src/services/assistant/retrievalService.js', () => ({ retrieveQuestion: mocks.retrieve }));
vi.mock('../src/services/assistant/indexService.js', () => ({ getIndexStatus: vi.fn(), startReindex: vi.fn(), disableAssistant: vi.fn() }));
import { requireAuth } from '../src/middleware/auth.js';
import { csrfProtection } from '../src/middleware/csrf.js';
import routes from '../src/routes/assistantRoutes.js';
const app = express();
app.use(express.json(), cookieParser(), csrfProtection, requireAuth);
app.use('/api/assistant', routes);
app.use(errorHandler);

describe('assistant retrieval endpoint', () => {
  it('rejects requests without a session or CSRF token', async () => {
    expect((await request(app).post('/api/assistant/search').send({ message: 'hello' })).status).toBe(403);
    expect(mocks.retrieve).not.toHaveBeenCalled();
  });
  it('uses the authenticated user, not a body-supplied user id', async () => {
    const cookie = `ams_session=${signSession({ id: 'userA', email: 'a@example.com' })}; ams_csrf=token`;
    const res = await request(app).post('/api/assistant/search').set('Cookie', cookie).set('X-CSRF-Token', 'token').send({ message: 'hello', userId: 'userB' });
    expect(res.status).toBe(400);
    const ok = await request(app).post('/api/assistant/search').set('Cookie', cookie).set('X-CSRF-Token', 'token').send({ message: 'hello' });
    expect(ok.status).toBe(200); expect(mocks.retrieve).toHaveBeenCalledWith('userA', 'hello');
  });
});
