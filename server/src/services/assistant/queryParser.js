// Deliberately small, transparent rules. Unknown natural-language conditions
// cannot be interpreted as exact database filters; callers must not infer facts.
const DAY = 86400000;
const utcDay = (now) => new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
export function parseQuestion(question, now = new Date()) {
  const text = String(question).trim();
  const lower = text.toLowerCase();
  // Protocol explanations are general knowledge even though they mention mail.
  const generalProtocol = /\b(?:difference|compare|what is|what are|explain|how does)\b/i.test(text) && /\b(?:imap|pop3|smtp)\b/i.test(text) && !/\b(?:my|mine|inbox|received)\b/i.test(text);
  const mailbox = !generalProtocol && /\b(?:e-?mails?|mailbox|inbox|unread|messages?|vip|vips|my manager|my boss|my supervisor|my colleagues?|needs? (?:a )?reply|from my)\b/i.test(text);
  if (!mailbox) return { kind: 'general', filters: {} };
  const filters = {};
  const day = utcDay(now);
  if (/\btoday\b/i.test(text)) { filters.since = day; filters.until = new Date(day.getTime() + DAY); }
  else if (/\byesterday\b/i.test(text)) { filters.since = new Date(day.getTime() - DAY); filters.until = day; }
  else if (/\b(?:last|this) week\b/i.test(text)) {
    const monday = new Date(day.getTime() - ((day.getUTCDay() + 6) % 7) * DAY);
    if (/\blast week\b/i.test(text)) { filters.since = new Date(monday.getTime() - 7 * DAY); filters.until = monday; }
    else { filters.since = monday; filters.until = new Date(monday.getTime() + 7 * DAY); }
  } else if (/\blast (?:7|seven) days\b/i.test(text)) { filters.since = new Date(day.getTime() - 6 * DAY); filters.until = new Date(day.getTime() + DAY); }
  if (/\bunread\b/i.test(text)) filters.unread = true;
  if (/\b(?:vip|vips)\b/i.test(text)) filters.vip = true;
  if (/\b(?:needs?|requires?) (?:a )?reply\b|\breply needed\b/i.test(text)) filters.requiresReply = true;
  const addr = text.match(/\bfrom\s+([\w.+-]+@[\w.-]+\.[a-z]{2,})/i);
  const person = text.match(/\bfrom\s+(.+?)(?=\s+(?:last|this|today|yesterday|on|about|regarding|in|with|that|who|said)\b|[?!,]|$)/i);
  if (!filters.vip && (addr || person)) filters.sender = (addr?.[1] || person[1]).trim().replace(/\.$/, '');
  if (/^(?:my\s+)?(?:boss|manager|supervisor|colleague|team|coworker)s?$/i.test(filters.sender || '')) filters.senderAmbiguous = true;
  const label = text.match(/\b(?:label|labelled|labeled)\s+["']?([\w-]+)["']?/i);
  if (label) filters.label = label[1];
  const count = /\bhow many\b|\bcount (?:my )?(?:emails?|messages?)\b/i.test(text);
  // Do not silently ignore common unsupported conditions and return a false count/list.
  if (/\b(?:attachments?|last month|this month|last year|this year|older than|before|after|since)\b/i.test(text) || (count && /\b(?:read|starred|unstarred|important|urgent|monday|tuesday|wednesday|thursday|friday|saturday|sunday|\d{4}-\d{2}-\d{2})\b/i.test(text)) || (count && !filters.sender && !filters.vip && /\b(?:my|the) (?:boss|manager|supervisor|colleague)\b/i.test(text))) {
    return { kind: 'clarification', filters, clarification: 'That filter is not supported yet. Try sender, unread, VIP, a label, today, yesterday, or last week.' };
  }
  if (count) {
    const topic = text.match(/\b(?:about|regarding|containing)\s+["']?([^?!]+?)["']?(?=\s+(?:last|this) week\b|\s+today\b|\s+yesterday\b|[?!]|$)/i);
    if (topic) filters.keyword = topic[1].trim().replace(/["'.]+$/, '').slice(0, 80);
    return { kind: 'count', filters };
  }
  const list = filters.unread || filters.vip || filters.requiresReply;
  // Topic-constrained lists need similarity rather than listing all matching metadata.
  const hasTopic = /\b(?:about|regarding|containing)\b/i.test(text);
  return { kind: list && !hasTopic ? 'list' : 'semantic', filters };
}

const stopwords = new Set('what did does do my the a an is are was were from about to me i in on of for and or any email emails mail message messages say said tell show find please this that last week today yesterday friday monday tuesday wednesday thursday saturday sunday'.split(' '));
export function keywordTerms(text) {
  return [...new Set((text.toLowerCase().match(/[\p{L}\p{N}@._-]{3,}/gu) || []).filter((w) => !stopwords.has(w)))].slice(0, 5);
}
