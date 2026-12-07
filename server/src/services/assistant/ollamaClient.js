// Local Ollama only. Never log prompts, model output, or email text.
import { assistantConfig } from '../../config/assistant.js';

const url = (endpoint) => `http://127.0.0.1:${assistantConfig.ollamaPort}${endpoint}`;
const signalFor = (signal) => signal
  ? AbortSignal.any([signal, AbortSignal.timeout(assistantConfig.timeoutMs)])
  : AbortSignal.timeout(assistantConfig.timeoutMs);

const post = async (endpoint, body, signal) => {
  let response;
  try {
    response = await fetch(url(endpoint), {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body), redirect: 'error', signal: signalFor(signal),
    });
  } catch (error) {
    if (error.name === 'AbortError' || error.name === 'TimeoutError') throw error;
    throw new Error('Local Ollama is unavailable. Start the local model server and try again.');
  }
  if (!response.ok) {
    if (response.status === 404) throw new Error('Local model not found. Download the configured model and try again.');
    throw new Error(`Local model server returned HTTP ${response.status}.`);
  }
  return response;
};

// Ollama supports remote aliases as well as local models. Check metadata before
// sending any input and reject them. Run the server with OLLAMA_NO_CLOUD=1 as
// an independent enforcement layer; the endpoint must be a trusted local server.
const assertLocalModel = async (model, signal) => {
  const response = await post('/api/show', { model }, signal);
  const metadata = await response.json();
  if (metadata.remote_model || metadata.remote_host) throw new Error('Remote Ollama models are not allowed.');
};

export const embedText = async (text, { signal } = {}) => {
  if (typeof text !== 'string' || !text.trim()) throw new Error('Text to embed must not be empty.');
  await assertLocalModel(assistantConfig.embeddingModel, signal);
  const response = await post('/api/embed', { model: assistantConfig.embeddingModel, input: text }, signal);
  const data = await response.json();
  const vector = data.embeddings?.[0];
  if (!Array.isArray(vector) || !vector.length || !vector.every(Number.isFinite)) throw new Error('Local embedding model returned an invalid vector.');
  return vector;
};

// Ollama streams newline-delimited JSON. The request and every response are
// bounded by the same local-only URL policy; cancellation aborts the stream.
export async function* generateText(prompt, { signal } = {}) {
  if (typeof prompt !== 'string' || !prompt.trim()) throw new Error('Prompt must not be empty.');
  await assertLocalModel(assistantConfig.generationModel, signal);
  const response = await post('/api/generate', { model: assistantConfig.generationModel, prompt, stream: true }, signal);
  if (!response.body) throw new Error('Local model server returned an empty stream.');
  const decoder = new TextDecoder();
  let buffer = '';
  let done = false;
  const parse = (line) => {
    let data;
    try { data = JSON.parse(line); } catch { throw new Error('Invalid response from local model server.'); }
    if (data.error) throw new Error('Local model generation failed.');
    if (data.remote_model || data.remote_host) throw new Error('Remote Ollama models are not allowed.');
    if (data.done) done = true;
    return typeof data.response === 'string' ? data.response : '';
  };
  for await (const chunk of response.body) {
    buffer += decoder.decode(chunk, { stream: true });
    let newline;
    while ((newline = buffer.indexOf('\n')) !== -1) {
      const line = buffer.slice(0, newline).trim(); buffer = buffer.slice(newline + 1);
      if (line) { const piece = parse(line); if (piece) yield piece; }
    }
    if (buffer.length > 1048576) throw new Error('Invalid response from local model server.');
  }
  buffer += decoder.decode();
  if (buffer.trim()) { const piece = parse(buffer.trim()); if (piece) yield piece; }
  if (!done) throw new Error('Local model response ended unexpectedly.');
}

// Chat API keeps system instructions separate from untrusted user/mail data.
// No tools or function-calling are supplied to Ollama.
export async function* generateChat(messages, { signal } = {}) {
  if (!Array.isArray(messages) || !messages.length) throw new Error('Chat messages are required.');
  await assertLocalModel(assistantConfig.generationModel, signal);
  const response = await post('/api/chat', { model: assistantConfig.generationModel, messages, stream: true, options: { num_predict: 600 } }, signal);
  if (!response.body) throw new Error('Local model server returned an empty stream.');
  const decoder = new TextDecoder();
  let buffer = '';
  let done = false;
  const parse = (line) => {
    let data;
    try { data = JSON.parse(line); } catch { throw new Error('Invalid response from local model server.'); }
    if (data.error) throw new Error('Local model generation failed.');
    if (data.remote_model || data.remote_host) throw new Error('Remote Ollama models are not allowed.');
    if (data.done) done = true;
    return typeof data.message?.content === 'string' ? data.message.content : '';
  };
  for await (const chunk of response.body) {
    buffer += decoder.decode(chunk, { stream: true });
    let newline;
    while ((newline = buffer.indexOf('\n')) !== -1) {
      const line = buffer.slice(0, newline).trim(); buffer = buffer.slice(newline + 1);
      if (line) { const piece = parse(line); if (piece) yield piece; }
    }
    if (buffer.length > 1048576) throw new Error('Invalid response from local model server.');
  }
  buffer += decoder.decode();
  if (buffer.trim()) { const piece = parse(buffer.trim()); if (piece) yield piece; }
  if (!done) throw new Error('Local model response ended unexpectedly.');
}
