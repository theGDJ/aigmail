import prisma from '../../lib/prisma.js';
import { assistantConfig } from '../../config/assistant.js';
import { AppError } from '../../lib/errors.js';
import { cleanForIndex, emailFingerprint } from './chunking.js';
import { getVectorStore } from './vectorStore.js';
import { embedText } from './ollamaClient.js';
import { parseQuestion, keywordTerms } from './queryParser.js';

const select = { id: true, sender: true, senderName: true, recipient: true, subject: true, body: true, receivedAt: true, isRead: true, labels: true };
const citation = (email) => ({ emailId: email.id, subject: email.subject, sender: email.sender, senderName: email.senderName, date: email.receivedAt });
const NOT_FOUND = "I couldn't find that in your emails.";
const matches = (value) => ({ contains: value, mode: 'insensitive' });

async function buildWhere(userId, filters) {
  const and = [];
  if (filters.unread) and.push({ isRead: false });
  if (filters.since || filters.until) and.push({ receivedAt: { ...(filters.since ? { gte: filters.since } : {}), ...(filters.until ? { lt: filters.until } : {}) } });
  if (filters.sender) and.push({ OR: [{ sender: matches(filters.sender) }, { senderName: matches(filters.sender) }] });
  if (filters.keyword) and.push({ OR: [{ subject: matches(filters.keyword) }, { body: matches(filters.keyword) }] });
  if (filters.label) and.push({ labels: { has: filters.label } });
  if (filters.requiresReply) and.push({ summary: { is: { requiresReply: true } } });
  if (filters.vip) {
    const contacts = await prisma.vipContact.findMany({ where: { userId }, select: { email: true } });
    if (!contacts.length) return null;
    and.push({ OR: contacts.map((contact) => ({ sender: { equals: contact.email, mode: 'insensitive' } })) });
  }
  return { account: { userId }, ...(and.length ? { AND: and } : {}) };
}

export async function retrieveQuestion(userId, message, { now = new Date(), signal } = {}) {
  if (!userId || typeof message !== 'string' || !message.trim()) throw new AppError('A question is required.', 400, 'INVALID_QUESTION');
  const store = getVectorStore();
  const initial = store.getState(userId);
  if (!initial.enabled) throw new AppError('Enable the assistant and start indexing first.', 409, 'ASSISTANT_DISABLED');
  const parsed = parseQuestion(message, now);
  const verifyEnabled = () => {
    const latest = store.getState(userId);
    if (!latest.enabled || latest.generation !== initial.generation) throw new AppError('Assistant settings changed; please retry.', 409, 'ASSISTANT_CHANGED');
  };
  if (parsed.kind === 'clarification') return { kind: 'clarification', message: parsed.clarification, citations: [], chunks: [] };
  if (parsed.kind === 'general') return { kind: 'general', citations: [], chunks: [] };
  if (parsed.filters.senderAmbiguous) return { kind: 'clarification', message: 'Please provide the sender’s name or email address.', citations: [], chunks: [] };
  const where = await buildWhere(userId, parsed.filters);
  verifyEnabled();
  const description = { ...parsed.filters, ...(parsed.filters.since ? { since: parsed.filters.since.toISOString() } : {}), ...(parsed.filters.until ? { until: parsed.filters.until.toISOString() } : {}) };
  if (!where) return { kind: parsed.kind, filters: description, total: 0, citations: [], chunks: [], notFound: true, message: NOT_FOUND };

  if (parsed.kind === 'count' || parsed.kind === 'list') {
    const [total, emails] = await Promise.all([
      prisma.email.count({ where }),
      prisma.email.findMany({ where, orderBy: [{ receivedAt: 'desc' }, { id: 'desc' }], take: assistantConfig.topK, select }),
    ]);
    verifyEnabled();
    return { kind: parsed.kind, filters: description, total, partial: total > emails.length,
      citations: emails.map(citation), chunks: emails.map((email) => ({ emailId: email.id, text: cleanForIndex(email).slice(0, 4000) })),
      notFound: total === 0, ...(total === 0 ? { message: NOT_FOUND } : {}),
      ...(parsed.filters.keyword ? { matchType: 'literal subject/body substring' } : {}),
      ...(parsed.filters.requiresReply ? { note: 'Only messages with an existing analysis marked as requiring a reply are counted.' } : {}),
    };
  }

  if (initial.status !== 'ready') return { kind: 'indexing', status: initial.status, message: initial.error || 'The assistant index is not ready yet.', citations: [], chunks: [] };
  // Metadata constraints are applied before vector ranking, and also rechecked
  // against the primary database after the search. No cross-user candidate query.
  const hasFilters = Object.keys(parsed.filters).some((key) => key !== 'senderAmbiguous');
  const ids = hasFilters ? (await prisma.email.findMany({ where, select: { id: true } })).map((e) => e.id) : null;
  if (ids && !ids.length) return { kind: 'semantic', filters: description, citations: [], chunks: [], notFound: true, message: NOT_FOUND };
  const vector = await embedText(message, { signal });
  verifyEnabled();
  const candidates = store.search(userId, assistantConfig.embeddingModel, vector, { emailIds: ids, terms: keywordTerms(message), limit: 100 });
  // Exact cosine similarity or a literal keyword match; this is heuristic, not
  // proof. Primary-store validation prevents stale/deleted rows being cited.
  const relevant = candidates.filter((row) => Number.isFinite(row.distance) && (row.distance <= 0.65 || row.hits > 0));
  const uniqueIds = [...new Set(relevant.map((c) => c.email_id))];
  const actual = uniqueIds.length ? await prisma.email.findMany({ where: { ...where, id: { in: uniqueIds } }, select }) : [];
  verifyEnabled();
  const byId = new Map(actual.map((email) => [email.id, email]));
  const chunks = []; const cited = new Map();
  for (const row of relevant) {
    const email = byId.get(row.email_id);
    if (!email || emailFingerprint(email, assistantConfig) !== row.fingerprint) continue;
    chunks.push({ emailId: email.id, text: row.text, distance: row.distance });
    if (!cited.has(email.id)) cited.set(email.id, citation(email));
    if (chunks.length === assistantConfig.topK) break;
  }
  return { kind: 'semantic', filters: description, chunks, citations: [...cited.values()], notFound: chunks.length === 0, ...(chunks.length === 0 ? { message: NOT_FOUND } : {}) };
}
