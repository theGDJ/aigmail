import { describe, it, expect, vi } from 'vitest';
import express from 'express';
import request from 'supertest';
import jwt from 'jsonwebtoken';
import { env } from '../src/config/env.js';
import { issueOutlookToken, requireOutlookToken } from '../src/lib/outlookToken.js';
import { errorHandler } from '../src/middleware/errorHandler.js';

vi.mock('../src/lib/prisma.js', () => ({ default: { user: { findUnique: vi.fn(async () => ({ premiumExpiresAt: new Date('2099-01-01'), sessionVersion: 0 })) } } }));
vi.mock('../src/services/ai/aiService.js', () => ({ default: {
  analyzeEmail: vi.fn(async () => ({ analysis: { summary: 'Test summary' }, engine: 'local' })),
  generateReply: vi.fn(async () => ({ reply: 'Test reply', engine: 'local' })),
} }));
import routes from '../src/routes/outlookRoutes.js';

const app = express();
app.use(express.json());
app.use('/outlook-api', requireOutlookToken, routes);
app.use(errorHandler);
const message = { subject: 'Hello', sender: 'sender@example.com', body: 'Please reply.' };
const send = (path, body, token = issueOutlookToken('user-id')) => request(app).post(`/outlook-api/${path}`).set('Authorization', `Bearer ${token}`).send(body);

describe('Outlook selected-message endpoints', () => {
  it('requires a scoped token and rejects normal session tokens', async () => {
    expect((await request(app).post('/outlook-api/analyze').send({ message })).status).toBe(401);
    expect((await send('analyze', { message }, jwt.sign({ sub: 'user-id' }, env.SESSION_SECRET))).status).toBe(401);
  });
  it('analyzes a supplied message without caching the response', async () => {
    const res = await send('analyze', { message });
    expect(res.status).toBe(200);
    expect(res.body.analysis.summary).toBe('Test summary');
    expect(res.headers['cache-control']).toBe('no-store');
  });
  it('returns an unsent reply', async () => {
    const res = await send('reply', { message, tone: 'FRIENDLY' });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ reply: 'Test reply', sent: false });
  });
  it('rejects excessive text, invalid tones and unknown fields', async () => {
    expect((await send('analyze', { message: { ...message, body: 'x'.repeat(50001) } })).status).toBe(400);
    expect((await send('reply', { message, tone: 'UNKNOWN' })).status).toBe(400);
    expect((await send('analyze', { message: { ...message, extra: 'x' } })).status).toBe(400);
  });
});
