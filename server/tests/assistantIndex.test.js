import { describe, it, expect, afterEach } from 'vitest';
import { chunkText, cleanForIndex, emailFingerprint } from '../src/services/assistant/chunking.js';
import { createVectorStore } from '../src/services/assistant/vectorStore.js';

const config = { embeddingModel: 'local', chunkSizeTokens: 400, chunkOverlapTokens: 50 };
const email = { id: 'mail-1', sender: 'a@example.com', recipient: 'b@example.com', subject: 'Subject', body: 'Hello', receivedAt: new Date('2026-01-01'), isRead: false, labels: ['INBOX'] };
const stores = [];
const create = () => { const store = createVectorStore(':memory:'); stores.push(store); return store; };
afterEach(() => { while (stores.length) stores.pop().close(); });

describe('email chunking', () => {
  it('strips HTML, signatures and quoted content', () => {
    const text = cleanForIndex({ body: '<p>Important update</p><p>-- </p><p>Sender</p>\nOn Tuesday someone wrote:\nold text' });
    expect(text).toContain('Important update');
    expect(text).not.toContain('old text');
    expect(text).not.toContain('<p>');
  });
  it('produces overlapping bounded approximate chunks and handles huge words', () => {
    const chunks = chunkText(Array.from({ length: 80 }, (_, i) => `word${i}`).join(' '), 20, 4);
    expect(chunks.length).toBeGreaterThan(1);
    const lastWord = chunks[0].split(' ').at(-1);
    expect(chunks[1].split(' ')).toContain(lastWord);
    expect(chunkText('x'.repeat(5000), 20, 2).length).toBeGreaterThan(1);
    expect(chunkText('', 20, 2)).toEqual([]);
    expect(() => chunkText('text', 5, 5)).toThrow();
  });
  it('fingerprints edits, read state and embedding settings', () => {
    expect(emailFingerprint(email, config)).not.toEqual(emailFingerprint({ ...email, isRead: true }, config));
    expect(emailFingerprint(email, config)).not.toEqual(emailFingerprint(email, { ...config, embeddingModel: 'other' }));
  });
});

describe('SQLite vector index', () => {
  it('stores independent user data, replaces updates, and disables only one user', () => {
    const store = create();
    for (const user of ['a', 'b']) store.setState(user, { enabled: 1, generation: 1 });
    store.replace('a', email, 'first', [{ text: 'A', vector: [1, 0] }], 'local', 1);
    store.replace('b', email, 'first', [{ text: 'B', vector: [0, 1] }], 'local', 1);
    expect(store.chunksForUser('a').map((r) => r.text)).toEqual(['A']);
    expect(store.chunksForUser('b').map((r) => r.text)).toEqual(['B']);
    store.replace('a', { ...email, isRead: true }, 'second', [{ text: 'updated', vector: [1, 1] }], 'local', 1);
    expect(store.chunksForUser('a')).toMatchObject([{ text: 'updated', is_read: 1 }]);
    store.disable('a');
    expect(store.chunksForUser('a')).toHaveLength(0);
    expect(store.chunksForUser('b')).toHaveLength(1);
    expect(store.replace('a', email, 'old', [{ text: 'stale', vector: [1] }], 'local', 1)).toBe(false);
  });
  it('does not resurrect a deleted email when an embed completes late', () => {
    const store = create(); store.setState('a', { enabled: 1, generation: 1 });
    store.replace('a', email, 'first', [{ text: 'original', vector: [1] }], 'local', 1);
    store.markDeleted('a', email.id);
    expect(store.replace('a', email, 'late', [{ text: 'stale', vector: [1] }], 'local', 1)).toBe(false);
    expect(store.chunksForUser('a')).toHaveLength(0);
  });
});
