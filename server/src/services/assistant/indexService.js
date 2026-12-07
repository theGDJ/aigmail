import fs from 'node:fs';
import prisma from '../../lib/prisma.js';
import { hasPremium } from '../../lib/premium.js';
import { assistantConfig } from '../../config/assistant.js';
import { chunkText, cleanForIndex, emailFingerprint } from './chunking.js';
import { embedText } from './ollamaClient.js';
import { getVectorStore } from './vectorStore.js';

// A single in-process worker serializes model calls. On restart, enabled users
// are rescanned, so unfinished work is recoverable from the primary database.
const pending = new Map();
let workerActive = false;
const select = { id: true, sender: true, senderName: true, recipient: true, subject: true, body: true, receivedAt: true, isRead: true, labels: true };
const active = (store, userId, generation) => {
  const s = store.getState(userId);
  return s.enabled === 1 && s.generation === generation;
};
const setIfActive = (store, userId, generation, patch) => {
  if (active(store, userId, generation)) store.setState(userId, patch);
};

async function indexUser(userId, job) {
  const store = getVectorStore();
  const { generation, controller } = job;
  if (!active(store, userId, generation)) return;
  try {
    const user = await prisma.user.findUnique({ where: { id: userId }, select: { premiumExpiresAt: true } });
    if (!hasPremium(user)) { setIfActive(store, userId, generation, { status: 'paused', error: 'Premium access required.' }); return; }
    const total = await prisma.email.count({ where: { account: { userId } } });
    setIfActive(store, userId, generation, { status: 'indexing', total, processed: 0, error: null });
    let cursor;
    let processed = 0;
    while (active(store, userId, generation)) {
      const emails = await prisma.email.findMany({
        where: { account: { userId }, ...(cursor ? { id: { gt: cursor } } : {}) },
        orderBy: { id: 'asc' }, take: 50, select,
      });
      if (!emails.length) break;
      for (const email of emails) {
        const user = await prisma.user.findUnique({ where: { id: userId }, select: { premiumExpiresAt: true } });
        if (!hasPremium(user)) { setIfActive(store, userId, generation, { status: 'paused', error: 'Premium access required.' }); return; }
        if (!active(store, userId, generation)) return;
        const fingerprint = emailFingerprint(email, assistantConfig);
        if (store.getFingerprint(userId, email.id) !== fingerprint) {
          // Remove stale derived content before making potentially slow model calls.
          store.removeEmail(userId, email.id);
          const body = cleanForIndex(email);
          const text = body || email.subject || '(empty message)';
          const parts = chunkText(text, assistantConfig.chunkSizeTokens, assistantConfig.chunkOverlapTokens);
          const chunks = [];
          for (const part of parts) {
            if (!active(store, userId, generation)) return;
            chunks.push({ text: part, vector: await embedText(part, { signal: controller.signal }) });
          }
          // Do not resurrect deleted, edited, or reassigned mail after a slow embedding.
          const fresh = await prisma.email.findFirst({ where: { id: email.id, account: { userId } }, select });
          if (!active(store, userId, generation)) return;
          if (fresh && emailFingerprint(fresh, assistantConfig) === fingerprint) {
            store.replace(userId, fresh, fingerprint, chunks, assistantConfig.embeddingModel, generation);
          } else if (fresh) {
            job.dirty = true;
          } else {
            store.removeEmail(userId, email.id);
          }
        }
        processed += 1;
        setIfActive(store, userId, generation, { processed: Math.min(processed, total) });
      }
      cursor = emails[emails.length - 1].id;
    }
    // Reconcile deleted messages after restart or missed hooks, scoped per user.
    for (const id of store.emailIds(userId)) {
      if (!active(store, userId, generation)) return;
      const exists = await prisma.email.findFirst({ where: { id, account: { userId } }, select: { id: true } });
      if (!exists) store.removeEmail(userId, id);
    }
    setIfActive(store, userId, generation, { status: 'ready', processed: total, error: null });
  } catch (err) {
    if (active(store, userId, generation)) {
      const modelError = /Local (Ollama|model|embedding)/.test(err.message || '');
      setIfActive(store, userId, generation, { status: 'error', error: modelError ? 'Local model unavailable or invalid. Check Ollama and retry indexing.' : 'Indexing failed. Retry after checking the local service.' });
    }
  }
}

async function drain() {
  if (workerActive) return;
  workerActive = true;
  try {
    while (pending.size) {
      const [userId, job] = pending.entries().next().value;
      pending.delete(userId);
      running.set(userId, job);
      await indexUser(userId, job);
      running.delete(userId);
      if (job.dirty && active(getVectorStore(), userId, job.generation) && getVectorStore().getState(userId).status !== 'error') {
        pending.set(userId, { generation: job.generation, controller: new AbortController(), dirty: false });
      }
    }
  } finally { workerActive = false; }
}
const running = new Map();

export function queueIndex(userId) {
  const store = getVectorStore();
  const state = store.getState(userId);
  if (!state.enabled) return;
  const current = running.get(userId) || pending.get(userId);
  if (current && current.generation === state.generation) { current.dirty = true; return; }
  pending.set(userId, { generation: state.generation, controller: new AbortController(), dirty: false });
  store.setState(userId, { status: 'queued', error: null });
  setImmediate(() => drain().catch(() => {}));
}
export function startReindex(userId) {
  const store = getVectorStore();
  running.get(userId)?.controller.abort();
  pending.get(userId)?.controller.abort();
  pending.delete(userId);
  const generation = store.getState(userId).generation + 1;
  store.setState(userId, { enabled: 1, generation, status: 'queued', processed: 0, total: 0, error: null });
  queueIndex(userId);
  return getIndexStatus(userId);
}
export function disableAssistant(userId) {
  running.get(userId)?.controller.abort(); pending.get(userId)?.controller.abort(); pending.delete(userId);
  getVectorStore().disable(userId);
  return getIndexStatus(userId);
}
export function getIndexStatus(userId) {
  const state = getVectorStore().getState(userId);
  return { enabled: Boolean(state.enabled), status: state.status, processed: state.processed, total: state.total, error: state.error };
}
export function onMailboxChanged(userId) {
  // Do not create an index or enable processing for users who never opted in.
  if (fs.existsSync(assistantConfig.vectorPath)) queueIndex(userId);
}
export function onEmailDeleted(userId, emailId) {
  if (fs.existsSync(assistantConfig.vectorPath)) getVectorStore().markDeleted(userId, emailId);
}
export function onEmailDeleteFailed(userId, emailId) {
  if (fs.existsSync(assistantConfig.vectorPath)) { getVectorStore().unmarkDeleted(userId, emailId); queueIndex(userId); }
}
export function resumeIndexing() {
  if (!fs.existsSync(assistantConfig.vectorPath)) return;
  const store = getVectorStore();
  for (const userId of store.enabledUsers()) queueIndex(userId);
}
