import fs from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3';
import * as sqliteVec from 'sqlite-vec';
import { assistantConfig } from '../../config/assistant.js';

// Single local SQLite file. Every row is keyed by authenticated user. Vectors
// are float32 blobs; sqlite-vec supplies distance functions in retrieval.
export function createVectorStore(filename = assistantConfig.vectorPath) {
  if (filename !== ':memory:') {
    fs.mkdirSync(path.dirname(filename), { recursive: true, mode: 0o700 });
    const fd = fs.openSync(filename, 'a', 0o600); fs.closeSync(fd);
    fs.chmodSync(filename, 0o600);
  }
  const db = new Database(filename);
  db.pragma('journal_mode = DELETE');
  db.pragma('secure_delete = ON');
  db.pragma('foreign_keys = ON');
  sqliteVec.load(db);
  db.exec(`
    CREATE TABLE IF NOT EXISTS assistant_state (
      user_id TEXT PRIMARY KEY, enabled INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'disabled', generation INTEGER NOT NULL DEFAULT 0, processed INTEGER NOT NULL DEFAULT 0,
      total INTEGER NOT NULL DEFAULT 0, error TEXT, updated_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS indexed_emails (
      user_id TEXT NOT NULL, email_id TEXT NOT NULL, fingerprint TEXT NOT NULL,
      model TEXT NOT NULL, PRIMARY KEY (user_id, email_id)
    );
    CREATE TABLE IF NOT EXISTS email_chunks (
      user_id TEXT NOT NULL, email_id TEXT NOT NULL, chunk_number INTEGER NOT NULL,
      text TEXT NOT NULL, sender TEXT NOT NULL, recipient TEXT, subject TEXT NOT NULL,
      received_at TEXT NOT NULL, is_read INTEGER NOT NULL, labels TEXT NOT NULL,
      model TEXT NOT NULL, embedding BLOB NOT NULL,
      PRIMARY KEY (user_id, email_id, chunk_number),
      FOREIGN KEY (user_id, email_id) REFERENCES indexed_emails(user_id, email_id) ON DELETE CASCADE
    );
    CREATE INDEX IF NOT EXISTS chunks_owner ON email_chunks(user_id, model);
    CREATE TABLE IF NOT EXISTS deleted_emails (user_id TEXT NOT NULL, email_id TEXT NOT NULL, PRIMARY KEY(user_id, email_id));
  `);
  const now = () => new Date().toISOString();
  const state = db.prepare('SELECT * FROM assistant_state WHERE user_id = ?');
  const upsertState = db.prepare(`INSERT INTO assistant_state(user_id, enabled, status, generation, processed, total, error, updated_at)
    VALUES (@user_id, @enabled, @status, @generation, @processed, @total, @error, @updated_at)
    ON CONFLICT(user_id) DO UPDATE SET enabled=excluded.enabled, status=excluded.status, generation=excluded.generation, processed=excluded.processed,
    total=excluded.total, error=excluded.error, updated_at=excluded.updated_at`);
  const setState = (userId, patch) => {
    const previous = state.get(userId) || { user_id: userId, enabled: 0, status: 'disabled', generation: 0, processed: 0, total: 0, error: null };
    const next = { ...previous, ...patch, user_id: userId, updated_at: now() };
    upsertState.run(next);
    return next;
  };
  const indexed = db.prepare('SELECT fingerprint FROM indexed_emails WHERE user_id=? AND email_id=?');
  const remove = db.prepare('DELETE FROM indexed_emails WHERE user_id=? AND email_id=?');
  const insertEmail = db.prepare('INSERT INTO indexed_emails(user_id,email_id,fingerprint,model) VALUES (?,?,?,?)');
  const insertChunk = db.prepare(`INSERT INTO email_chunks(user_id,email_id,chunk_number,text,sender,recipient,subject,received_at,is_read,labels,model,embedding)
    VALUES (@user_id,@email_id,@chunk_number,@text,@sender,@recipient,@subject,@received_at,@is_read,@labels,@model,@embedding)`);
  const replace = db.transaction((userId, email, fingerprint, chunks, model, generation) => {
    const current = state.get(userId);
    if (!current?.enabled || current.generation !== generation || db.prepare('SELECT 1 FROM deleted_emails WHERE user_id=? AND email_id=?').get(userId, email.id)) return false;
    remove.run(userId, email.id);
    insertEmail.run(userId, email.id, fingerprint, model);
    chunks.forEach(({ text, vector }, i) => {
      const embedding = Buffer.from(new Float32Array(vector).buffer);
      db.prepare('SELECT vec_length(?) AS dimensions').get(embedding);
      insertChunk.run({ user_id: userId, email_id: email.id, chunk_number: i, text,
        sender: email.sender, recipient: email.recipient || null, subject: email.subject,
        received_at: new Date(email.receivedAt).toISOString(), is_read: email.isRead ? 1 : 0,
        labels: JSON.stringify(email.labels || []), model, embedding });
    });
    return true;
  });
  const disable = db.transaction((userId) => {
    db.prepare('DELETE FROM indexed_emails WHERE user_id=?').run(userId);
    db.prepare('DELETE FROM deleted_emails WHERE user_id=?').run(userId);
    setState(userId, { enabled: 0, status: 'disabled', generation: (state.get(userId)?.generation || 0) + 1, processed: 0, total: 0, error: null });
  });
  return {
    getState: (userId) => state.get(userId) || { user_id: userId, enabled: 0, status: 'disabled', generation: 0, processed: 0, total: 0, error: null },
    setState, disable, replace,
    getFingerprint: (userId, emailId) => indexed.get(userId, emailId)?.fingerprint,
    removeEmail: (userId, emailId) => remove.run(userId, emailId),
    markDeleted: db.transaction((userId, emailId) => { db.prepare('INSERT OR IGNORE INTO deleted_emails(user_id,email_id) VALUES (?,?)').run(userId, emailId); remove.run(userId, emailId); }),
    unmarkDeleted: (userId, emailId) => db.prepare('DELETE FROM deleted_emails WHERE user_id=? AND email_id=?').run(userId, emailId),
    emailIds: (userId) => db.prepare('SELECT email_id FROM indexed_emails WHERE user_id=?').all(userId).map((row) => row.email_id),
    enabledUsers: () => db.prepare('SELECT user_id FROM assistant_state WHERE enabled=1').all().map((row) => row.user_id),
    // Filter by owner *inside* SQL, before candidate selection or ranking.
    search: (userId, model, vector, { emailIds = null, terms = [], limit = 48 } = {}) => {
      if (!userId || !Array.isArray(vector) || !vector.length || !vector.every(Number.isFinite) || !vector.some((v) => v !== 0)) throw new Error('Invalid search vector.');
      if (emailIds && emailIds.length === 0) return [];
      const embedding = Buffer.from(new Float32Array(vector).buffer);
      const hits = terms.slice(0, 5).map((_, i) => `(CASE WHEN instr(lower(c.text || ' ' || c.subject || ' ' || c.sender), @term${i}) > 0 THEN 1 ELSE 0 END)`).join(' + ') || '0';
      const params = { userId, model, embedding, dimensions: vector.length, limit: Math.min(Math.max(limit, 1), 100) };
      terms.slice(0, 5).forEach((term, i) => { params[`term${i}`] = term.toLowerCase(); });
      if (emailIds) params.emailIds = JSON.stringify(emailIds);
      return db.prepare(`SELECT c.email_id, c.chunk_number, c.text, i.fingerprint,
        vec_distance_cosine(c.embedding, @embedding) AS distance, (${hits}) AS hits
        FROM email_chunks c JOIN indexed_emails i ON i.user_id=c.user_id AND i.email_id=c.email_id
        WHERE c.user_id=@userId AND c.model=@model AND vec_length(c.embedding)=@dimensions
          ${emailIds ? 'AND c.email_id IN (SELECT value FROM json_each(@emailIds))' : ''}
        ORDER BY (vec_distance_cosine(c.embedding, @embedding) - 0.08 * (${hits})) ASC, c.email_id, c.chunk_number
        LIMIT @limit`).all(params);
    },
    // Kept scoped for tests and eventual retrieval; never query global chunks.
    chunksForUser: (userId) => db.prepare('SELECT * FROM email_chunks WHERE user_id=? ORDER BY email_id, chunk_number').all(userId),
    close: () => db.close(),
  };
}
let singleton;
export const getVectorStore = () => singleton ||= createVectorStore();
