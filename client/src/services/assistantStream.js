import api, { ApiError, readCookie } from './api.js';

// fetch is used instead of axios to consume NDJSON incrementally. Keep the same
// base URL, cookies and CSRF behavior as the rest of the application.
export async function* streamAssistant(message, history, signal) {
  const base = (api.defaults.baseURL || '/api').replace(/\/$/, '');
  const csrf = readCookie('ams_csrf');
  const response = await fetch(`${base}/assistant/chat`, {
    method: 'POST', credentials: 'include', signal,
    headers: { 'Content-Type': 'application/json', ...(csrf ? { 'X-CSRF-Token': csrf } : {}) },
    body: JSON.stringify({ message, history }),
  });
  if (!response.ok) {
    const payload = await response.json().catch(() => ({}));
    throw new ApiError(payload.error?.message || `Request failed (${response.status}).`, { status: response.status, code: payload.error?.code });
  }
  if (!response.body) throw new Error('Streaming is not supported by this browser.');
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let completed = false;
  const parse = (line) => {
    try { return JSON.parse(line); } catch { throw new Error('The assistant returned an invalid response.'); }
  };
  try {
    while (true) {
      const { value, done } = await reader.read();
      buffer += decoder.decode(value || new Uint8Array(), { stream: !done });
      const lines = buffer.split('\n'); buffer = lines.pop();
      if (done && buffer.trim()) { lines.push(buffer); buffer = ''; }
      for (const line of lines) {
        if (!line.trim()) continue;
        const event = parse(line);
        if (event.type === 'error') throw new ApiError(event.message || 'The assistant could not complete the request.', { code: event.code });
        if (event.type === 'done') completed = true;
        yield event;
      }
      if (buffer.length > 1048576) throw new Error('The assistant returned an invalid response.');
      if (done) break;
    }
    if (!completed) throw new Error('The assistant response ended unexpectedly.');
  } finally {
    // Cancel the response body on errors or when the caller stops consuming.
    if (!completed) await reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}
