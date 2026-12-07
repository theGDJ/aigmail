import crypto from 'node:crypto';
import { cleanEmailBody, htmlToText } from '../emailParser.js';

// Approximate token budget using UTF-8 bytes/4; split pathological long words
// into small pieces first. This is intentionally model-independent, not a
// tokenizer and makes no exact token-count guarantee.
export function chunkText(text, size = 400, overlap = 50) {
  if (!Number.isInteger(size) || size < 1 || !Number.isInteger(overlap) || overlap < 0 || overlap >= size) throw new Error('Invalid chunk size or overlap.');
  const words = String(text || '').match(/\S+/gu) || [];
  const units = words.flatMap((word) => {
    if (Math.ceil(Buffer.byteLength(word, 'utf8') / 4) <= size) return [word];
    const chars = Array.from(word); const parts = [];
    for (let i = 0; i < chars.length; i += 12) parts.push(chars.slice(i, i + 12).join(''));
    return parts;
  });
  const weight = (unit) => Math.max(1, Math.ceil(Buffer.byteLength(unit, 'utf8') / 4));
  const chunks = [];
  let start = 0;
  while (start < units.length) {
    let end = start; let tokens = 0;
    while (end < units.length && (tokens + weight(units[end]) <= size || end === start)) tokens += weight(units[end++]);
    chunks.push(units.slice(start, end).join(' '));
    if (end === units.length) break;
    let next = end; let used = 0;
    while (next > start + 1 && used + weight(units[next - 1]) <= overlap) used += weight(units[--next]);
    start = next;
  }
  return chunks;
}

export const cleanForIndex = (email) => {
  const body = String(email.body || '');
  const text = /<\/?(?:html|body|div|p|br|table|script|style)\b/i.test(body) ? htmlToText(body) : body;
  return cleanEmailBody(text);
};

export const emailFingerprint = (email, config) => crypto.createHash('sha256').update(JSON.stringify({
  body: cleanForIndex(email), subject: email.subject, sender: email.sender, senderName: email.senderName,
  recipient: email.recipient, receivedAt: email.receivedAt, isRead: email.isRead, labels: email.labels,
  model: config.embeddingModel, size: config.chunkSizeTokens, overlap: config.chunkOverlapTokens,
})).digest('hex');
