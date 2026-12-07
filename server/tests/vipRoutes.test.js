import { describe, it, expect, vi } from 'vitest';
import express from 'express';
import request from 'supertest';
import { errorHandler } from '../src/middleware/errorHandler.js';
const svc = vi.hoisted(() => ({ addVip: vi.fn(async (_user, email) => ({ email })), listVips: vi.fn(async () => []), removeVip: vi.fn(async () => ({ deleted: true })) }));
vi.mock('../src/services/vipService.js', () => svc);
vi.mock('../src/services/pinService.js', () => ({ listPins: vi.fn(async () => []), pinEmail: vi.fn(), viewPin: vi.fn(), unpinEmail: vi.fn() }));
import routes from '../src/routes/vipRoutes.js';
const app = express();
app.use(express.json());
app.use('/api/vip', (req, _res, next) => { req.user = { id: 'user' }; next(); }, routes);
app.use(errorHandler);
describe('VIP endpoints', () => {
  it('validates addresses at the API boundary', async () => {
    expect((await request(app).post('/api/vip/contacts').send({ email: 'not-an-email' })).status).toBe(400);
    expect(svc.addVip).not.toHaveBeenCalled();
  });
  it('adds using the authenticated user', async () => {
    const response = await request(app).post('/api/vip/contacts').send({ email: 'boss@example.com' });
    expect(response.status).toBe(201);
    expect(svc.addVip).toHaveBeenCalledWith('user', 'boss@example.com');
  });
  it('returns the configured limit', async () => {
    const response = await request(app).get('/api/vip/contacts');
    expect(response.body).toEqual({ contacts: [], max: 5 });
  });
});
