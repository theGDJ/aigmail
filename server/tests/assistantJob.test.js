import { describe, it, expect, vi } from 'vitest';
import { createVectorStore } from '../src/services/assistant/vectorStore.js';
const mocks = vi.hoisted(() => ({
  prisma: { user: { findUnique: vi.fn(async () => ({ premiumExpiresAt: new Date('2099-01-01') })) }, email: { count: vi.fn(), findMany: vi.fn(), findFirst: vi.fn() } },
  getStore: vi.fn(), embed: vi.fn(),
}));
vi.mock('../src/lib/prisma.js', () => ({ default: mocks.prisma }));
vi.mock('../src/services/assistant/vectorStore.js', async (importOriginal) => ({ ...(await importOriginal()), getVectorStore: mocks.getStore }));
vi.mock('../src/services/assistant/ollamaClient.js', () => ({ embedText: mocks.embed }));
import { startReindex, getIndexStatus, disableAssistant } from '../src/services/assistant/indexService.js';

const mail = { id: 'abc', sender: 'a@example.com', recipient: 'b@example.com', subject: 'Hello', body: 'Private test content', receivedAt: new Date('2026-01-01'), isRead: false, labels: ['INBOX'] };

describe('background index job', () => {
  it('indexes a user’s mail, reports progress, and removes it when disabled', async () => {
    const store = createVectorStore(':memory:'); mocks.getStore.mockReturnValue(store);
    mocks.prisma.email.count.mockResolvedValue(1);
    mocks.prisma.email.findMany.mockResolvedValueOnce([mail]).mockResolvedValueOnce([]);
    mocks.prisma.email.findFirst.mockImplementation(async ({ select }) => select.body ? mail : { id: mail.id });
    mocks.embed.mockResolvedValue([0.5, 0.2]);
    expect(startReindex('user').status).toBe('queued');
    await vi.waitFor(() => expect(getIndexStatus('user').status).toBe('ready'));
    expect(getIndexStatus('user')).toMatchObject({ total: 1, processed: 1 });
    expect(store.chunksForUser('user')).toMatchObject([{ text: 'Private test content', email_id: 'abc' }]);
    expect(store.chunksForUser('other')).toHaveLength(0);
    expect(mocks.prisma.email.findMany.mock.calls[0][0].where).toEqual({ account: { userId: 'user' } });
    disableAssistant('user');
    expect(store.chunksForUser('user')).toHaveLength(0);
    store.close();
  });
});
