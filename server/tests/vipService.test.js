import { beforeEach, describe, expect, it, vi } from 'vitest';

const db = vi.hoisted(() => ({
  vipContact: { findMany: vi.fn(), create: vi.fn(), deleteMany: vi.fn() },
  email: { findFirst: vi.fn(), findMany: vi.fn(), updateMany: vi.fn() },
}));
vi.mock('../src/lib/prisma.js', () => ({ default: db }));
vi.mock('../src/services/emailService.js', () => ({ serializeEmail: (email) => email }));
import { addVip, removeVip, shouldAutoPin } from '../src/services/vipService.js';
import { pinEmail, viewPin, unpinEmail, listPins } from '../src/services/pinService.js';

beforeEach(() => vi.resetAllMocks());

describe('VIP contacts', () => {
  it('normalizes addresses and assigns an available slot', async () => {
    db.vipContact.findMany.mockResolvedValue([{ slot: 0, email: 'other@example.com' }]);
    db.vipContact.create.mockImplementation(async ({ data }) => data);
    expect(await addVip('user', '  BOSS@Example.com ')).toEqual({ userId: 'user', email: 'boss@example.com', slot: 1 });
  });
  it('rejects duplicates and enforces the limit', async () => {
    db.vipContact.findMany.mockResolvedValue([{ email: 'boss@example.com', slot: 0 }]);
    await expect(addVip('user', 'BOSS@example.com')).rejects.toMatchObject({ code: 'VIP_DUPLICATE' });
    db.vipContact.findMany.mockResolvedValue(Array.from({ length: 5 }, (_, slot) => ({ email: `${slot}@example.com`, slot })));
    await expect(addVip('user', 'boss@example.com')).rejects.toMatchObject({ code: 'VIP_LIMIT' });
  });
  it('retries a concurrent slot collision without exceeding the limit', async () => {
    db.vipContact.findMany.mockResolvedValueOnce([]).mockResolvedValueOnce([{ slot: 0, email: 'other@example.com' }]);
    db.vipContact.create.mockRejectedValueOnce({ code: 'P2002' }).mockImplementationOnce(async ({ data }) => data);
    expect((await addVip('user', 'boss@example.com')).slot).toBe(1);
  });
  it('scopes deletion to the user and leaves pins untouched', async () => {
    db.vipContact.deleteMany.mockResolvedValue({ count: 1 });
    await removeVip('user', 'vip');
    expect(db.vipContact.deleteMany).toHaveBeenCalledWith({ where: { id: 'vip', userId: 'user' } });
    expect(db.email.updateMany).not.toHaveBeenCalled();
  });
  it('only pins inbox mail received after the sender became a VIP', () => {
    const contacts = [{ email: 'boss@example.com', createdAt: new Date('2026-01-02T00:00:00Z') }];
    const email = { sender: 'Boss@Example.com', receivedAt: new Date('2026-01-03T00:00:00Z'), labels: ['INBOX'] };
    expect(shouldAutoPin(email, contacts)).toBe(true);
    expect(shouldAutoPin({ ...email, receivedAt: new Date('2026-01-01T00:00:00Z') }, contacts)).toBe(false);
    expect(shouldAutoPin({ ...email, labels: ['TRASH'] }, contacts)).toBe(false);
    expect(shouldAutoPin({ ...email, sender: 'other@example.com' }, contacts)).toBe(false);
  });
});

describe('message pins', () => {
  it('blocks unpinning before viewing, scoped to the owner', async () => {
    db.email.updateMany.mockResolvedValue({ count: 0 });
    db.email.findFirst.mockResolvedValue({ isPinned: true, pinViewedAt: null });
    await expect(unpinEmail('user', 'email')).rejects.toMatchObject({ code: 'PIN_NOT_VIEWED' });
    expect(db.email.updateMany.mock.calls[0][0].where).toMatchObject({ id: 'email', account: { userId: 'user' }, isPinned: true, pinViewedAt: { not: null } });
  });
  it('allows unpin after viewing', async () => {
    db.email.updateMany.mockResolvedValue({ count: 1 });
    await expect(unpinEmail('user', 'email')).resolves.toEqual({ unpinned: true });
  });
  it('marks viewed without changing pin or read state', async () => {
    db.email.updateMany.mockResolvedValue({ count: 1 });
    await viewPin('user', 'email');
    expect(db.email.updateMany.mock.calls[0][0].data).toEqual({ pinViewedAt: expect.any(Date) });
  });
  it('does not allow pinning another user’s message or archived mail', async () => {
    db.email.findFirst.mockResolvedValueOnce(null).mockResolvedValueOnce({ labels: ['TRASH'] });
    await expect(pinEmail('user', 'email')).rejects.toMatchObject({ statusCode: 404 });
    await expect(pinEmail('user', 'email')).rejects.toMatchObject({ code: 'NOT_IN_INBOX' });
  });
  it('lists pins newest first scoped to the current user', async () => {
    db.email.findMany.mockResolvedValue([]);
    await listPins('user');
    expect(db.email.findMany.mock.calls[0][0]).toMatchObject({ where: { account: { userId: 'user' }, isPinned: true }, orderBy: [{ receivedAt: 'desc' }, { id: 'desc' }] });
  });
});
