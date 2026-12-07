// Local-only Mail Assistant configuration. The Ollama host is deliberately fixed
// to IPv4 loopback: never accept a URL, DNS hostname, proxy, or redirect here.
import 'dotenv/config';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const serverRoot = fileURLToPath(new URL('../../', import.meta.url));
const integer = (name, value, fallback, min, max) => {
  if (value === undefined || value === '') return fallback;
  const n = Number(value);
  if (!Number.isInteger(n) || n < min || n > max) throw new Error(`${name} must be an integer between ${min} and ${max}`);
  return n;
};
const model = (name, value, fallback) => {
  const result = value || fallback;
  // Ollama's :cloud aliases or explicit addresses must never be used here.
  if (!/^[a-zA-Z0-9][a-zA-Z0-9._/-]*(?::[a-zA-Z0-9._-]+)?$/.test(result) || /:cloud$/i.test(result)) {
    throw new Error(`${name} must be a local Ollama model name (cloud models are not allowed)`);
  }
  return result;
};

export const assistantConfig = Object.freeze({
  ollamaPort: integer('ASSISTANT_OLLAMA_PORT', process.env.ASSISTANT_OLLAMA_PORT, 11434, 1, 65535),
  generationModel: model('ASSISTANT_GENERATION_MODEL', process.env.ASSISTANT_GENERATION_MODEL, 'llama3.2:3b'),
  embeddingModel: model('ASSISTANT_EMBEDDING_MODEL', process.env.ASSISTANT_EMBEDDING_MODEL, 'nomic-embed-text'),
  chunkSizeTokens: integer('ASSISTANT_CHUNK_SIZE', process.env.ASSISTANT_CHUNK_SIZE, 400, 100, 1000),
  chunkOverlapTokens: integer('ASSISTANT_CHUNK_OVERLAP', process.env.ASSISTANT_CHUNK_OVERLAP, 50, 0, 99),
  topK: integer('ASSISTANT_TOP_K', process.env.ASSISTANT_TOP_K, 6, 1, 8),
  vectorPath: path.resolve(serverRoot, process.env.ASSISTANT_VECTOR_PATH || 'data/mail-assistant.sqlite'),
  timeoutMs: integer('ASSISTANT_MODEL_TIMEOUT_MS', process.env.ASSISTANT_MODEL_TIMEOUT_MS, 120000, 1000, 900000),
});
export default assistantConfig;
