import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';
import { createVectorStore } from '../src/services/assistant/vectorStore.js';
import { emailFingerprint } from '../src/services/assistant/chunking.js';
import { assistantConfig } from '../src/config/assistant.js';
import { parseQuestion } from '../src/services/assistant/queryParser.js';

const mocks = vi.hoisted(() => ({
  db: { email: { count: vi.fn(), findMany: vi.fn() }, vipContact: { findMany: vi.fn() } },
  store: vi.fn(), embed: vi.fn(),
}));
vi.mock('../src/lib/prisma.js', () => ({ default: mocks.db }));
vi.mock('../src/services/assistant/vectorStore.js', async (original) => ({ ...(await original()), getVectorStore: mocks.store }));
vi.mock('../src/services/assistant/ollamaClient.js', () => ({ embedText: mocks.embed }));
import { retrieveQuestion } from '../src/services/assistant/retrievalService.js';

const now = new Date('2026-12-09T12:00:00Z');
const a = { id: 'a', sender: 'priya@example.com', senderName: 'Priya', recipient: 'me@example.com', subject: 'Invoice', body: 'Please send the invoice.', receivedAt: new Date('2026-12-02T12:00:00Z'), isRead: false, labels: ['INBOX'] };
const b = { ...a, id: 'b', sender: 'secret@example.com', subject: 'Secret', body: 'User B private data' };
let store;
beforeEach(() => {
  vi.resetAllMocks(); store = createVectorStore(':memory:'); mocks.store.mockReturnValue(store);
  store.setState('userA', { enabled: 1, generation: 1, status: 'ready' });
  store.setState('userB', { enabled: 1, generation: 1, status: 'ready' });
  store.replace('userA', a, emailFingerprint(a, assistantConfig), [{ text: a.body, vector: [1, 0] }], assistantConfig.embeddingModel, 1);
  store.replace('userB', b, emailFingerprint(b, assistantConfig), [{ text: b.body, vector: [1, 0] }], assistantConfig.embeddingModel, 1);
  mocks.embed.mockResolvedValue([1, 0]);
});
afterEach(() => store.close());

describe('question parsing', () => {
  it('recognizes general protocol questions rather than searching email', () => expect(parseQuestion('What is the difference between IMAP and POP3?', now).kind).toBe('general'));
  it('parses sender and UTC last-week range for database counts', () => {
    const query = parseQuestion('How many emails from Priya last week?', now);
    expect(query.kind).toBe('count'); expect(query.filters.sender).toBe('Priya');
    expect(query.filters.since.toISOString()).toBe('2026-11-30T00:00:00.000Z');
    expect(query.filters.until.toISOString()).toBe('2026-12-07T00:00:00.000Z');
  });
  it('does not discard unsupported count filters', () => expect(parseQuestion('How many emails with attachments last month?', now).kind).toBe('clarification'));
  it('recognizes unread, VIP and reply queries', () => {
    expect(parseQuestion('Summarize today’s unread emails', now)).toMatchObject({ kind: 'list', filters: { unread: true } });
    expect(parseQuestion('Any emails from my VIPs?', now)).toMatchObject({ kind: 'list', filters: { vip: true } });
    expect(parseQuestion('What needs a reply?', now)).toMatchObject({ kind: 'list', filters: { requiresReply: true } });
  });
});

describe('scoped retrieval', () => {
  it('filters vector candidates inside SQLite, independently of the primary DB', () => {
    expect(store.search('userA', assistantConfig.embeddingModel, [1, 0]).map((r) => r.email_id)).toEqual(['a']);
    expect(store.search('userB', assistantConfig.embeddingModel, [1, 0]).map((r) => r.email_id)).toEqual(['b']);
    expect(store.search('userA', assistantConfig.embeddingModel, [1, 0], { emailIds: ['b'] })).toEqual([]);
  });
  it('returns only owned, fresh citations and chunks', async () => {
    mocks.db.email.findMany.mockImplementation(async ({ where }) => where.account.userId === 'userA' ? [a] : [b]);
    const result = await retrieveQuestion('userA', 'Do I have emails about invoices?', { now });
    expect(result.chunks.map((c) => c.emailId)).toEqual(['a']);
    expect(JSON.stringify(result)).not.toContain('User B private');
    expect(mocks.db.email.findMany.mock.calls[0][0].where).toMatchObject({ account: { userId: 'userA' }, id: { in: ['a'] } });
  });
  it('does not use stale or deleted results', async () => {
    mocks.db.email.findMany.mockResolvedValue([{ ...a, body: 'Changed since indexing' }]);
    const result = await retrieveQuestion('userA', 'Do I have emails about invoices?', { now });
    expect(result).toMatchObject({ notFound: true, chunks: [], citations: [] });
  });
  it('counts via the scoped primary database, not embeddings', async () => {
    mocks.db.email.count.mockResolvedValue(42); mocks.db.email.findMany.mockResolvedValue([a]);
    const result = await retrieveQuestion('userA', 'How many emails from Priya last week?', { now });
    expect(result).toMatchObject({ kind: 'count', total: 42, partial: true });
    expect(mocks.db.email.count.mock.calls[0][0].where).toMatchObject({ account: { userId: 'userA' } });
    expect(mocks.embed).not.toHaveBeenCalled();
  });
  it('asks for clarification when a relationship name cannot be resolved', async () => {
    const result = await retrieveQuestion('userA', 'How many emails from my boss last week?', { now });
    expect(result.kind).toBe('clarification'); expect(mocks.db.email.count).not.toHaveBeenCalled();
  });
  it('does not search before indexing is ready and does not call embeddings for general questions', async () => {
    store.setState('userA', { status: 'indexing' });
    expect((await retrieveQuestion('userA', 'Do I have any emails about invoices?', { now })).kind).toBe('indexing');
    expect((await retrieveQuestion('userA', 'What is the difference between IMAP and POP3?', { now })).kind).toBe('general');
    expect(mocks.embed).not.toHaveBeenCalled();
  });
  it('returns not found for vector dimensions without matching candidates', async () => {
    mocks.embed.mockResolvedValue([1, 0, 0]);
    expect(await retrieveQuestion('userA', 'Do I have emails about invoices?', { now })).toMatchObject({ notFound: true, citations: [] });
  });
  it('aborts retrieval when user disables the assistant during embedding', async () => {
    mocks.embed.mockImplementation(async () => { store.disable('userA'); return [1, 0]; });
    await expect(retrieveQuestion('userA', 'Do I have emails about invoices?', { now })).rejects.toMatchObject({ code: 'ASSISTANT_CHANGED' });
  });
});
