import { beforeEach, describe, it, expect, vi } from 'vitest';
const { db, provider, getProvider } = vi.hoisted(() => ({
  db: {
    emailAccount: { findMany: vi.fn(), update: vi.fn() },
    email: { findUnique: vi.fn(), upsert: vi.fn(), findMany: vi.fn(), updateMany: vi.fn() },
    vipContact: { findMany: vi.fn() }, pinSuppression: { findUnique: vi.fn() },
  },
  provider: { id: 'gmail', listMessages: vi.fn(), getMessage: vi.fn(), getProfile: vi.fn() },
  getProvider: vi.fn(),
}));
vi.mock('../src/lib/prisma.js', () => ({ default: db }));
vi.mock('../src/services/providers/index.js', () => ({ getProviderForAccount: getProvider }));
vi.mock('../src/services/ai/aiService.js', () => ({ default: {} }));
import { syncEmails, analyzeMissingSummaries } from '../src/services/emailService.js';
const message = { externalId: 'remote-1', sender: 'boss@example.com', subject: 'Test', body: 'hi', labels: ['INBOX'], receivedAt: new Date('2026-01-02T00:00:00Z') };
beforeEach(() => {
  vi.resetAllMocks(); getProvider.mockReturnValue(provider);
  db.emailAccount.findMany.mockResolvedValue([{ id: 'account', email: 'me@example.com' }]);
  db.vipContact.findMany.mockResolvedValue([{ email: 'boss@example.com', createdAt: new Date('2026-01-01T00:00:00Z') }]);
  provider.listMessages.mockResolvedValue({ messages: [{ externalId: 'remote-1' }] });
  provider.getMessage.mockResolvedValue(message); provider.getProfile.mockResolvedValue({ email: 'me@example.com' });
  db.email.findUnique.mockResolvedValue(null); db.pinSuppression.findUnique.mockResolvedValue(null);
  db.email.findMany.mockResolvedValue([]);
});
describe('VIP sync', () => {
  it('pins only newly created eligible messages', async () => {
    await syncEmails('user');
    expect(db.email.upsert.mock.calls[0][0].create).toMatchObject({ isPinned: true, pinSource: 'VIP' });
    expect(db.email.upsert.mock.calls[0][0].update).not.toHaveProperty('isPinned');
  });
  it('does not repin a message that was deleted from the local cache', async () => {
    db.pinSuppression.findUnique.mockResolvedValue({ id: 'suppressed' });
    await syncEmails('user');
    expect(db.email.upsert.mock.calls[0][0].create).not.toHaveProperty('isPinned');
  });
  it('clears a pin when Gmail reports an archive or deletion', async () => {
    provider.listMessages.mockResolvedValue({ messages: [] });
    db.email.findMany.mockResolvedValue([{ id: 'a', externalId: 'archived' }, { id: 'b', externalId: 'deleted' }]);
    provider.getMessage.mockResolvedValueOnce({ labels: ['IMPORTANT'] }).mockRejectedValueOnce({ code: 'MESSAGE_NOT_FOUND' });
    await syncEmails('user');
    expect(db.email.updateMany).toHaveBeenCalledTimes(2);
    expect(db.email.updateMany.mock.calls[0][0].data).toMatchObject({ isPinned: false, labels: ['IMPORTANT'] });
    expect(db.email.updateMany.mock.calls[1][0].data).toMatchObject({ isPinned: false });
  });
  it('retains pins when the provider fails transiently', async () => {
    provider.listMessages.mockResolvedValue({ messages: [] });
    db.email.findMany.mockResolvedValue([{ id: 'a', externalId: 'remote' }]);
    provider.getMessage.mockRejectedValue({ code: 'RATE_LIMITED', message: 'try later' });
    await syncEmails('user');
    expect(db.email.updateMany).not.toHaveBeenCalled();
  });
  it('does not perform analysis during background polling', async () => {
    expect(await analyzeMissingSummaries('user', { limit: 0 })).toEqual({ pending: 0, analyzed: 0 });
    expect(db.email.findMany).not.toHaveBeenCalled();
  });
});
