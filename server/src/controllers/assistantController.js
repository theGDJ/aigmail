import { streamAssistant, cancelUserChats } from '../services/assistant/chatService.js';

// Only safe, fixed messages are exposed: model or database errors may contain
// sensitive input. Request and response contents must never be logged.
const safeError = (error) => {
  if (error?.code === 'ASSISTANT_DISABLED') return { code: error.code, message: 'Enable the assistant and start indexing first.' };
  if (error?.code === 'ASSISTANT_CHANGED') return { code: error.code, message: 'Assistant settings changed; please retry.' };
  if (error?.name === 'AbortError') return { code: 'STOPPED', message: 'Generation stopped.' };
  if (error?.name === 'TimeoutError') return { code: 'MODEL_TIMEOUT', message: 'The local model timed out. Please try again.' };
  if (/Local (Ollama|model|embedding)/.test(error?.message || '') || /Remote Ollama models/.test(error?.message || '')) return { code: 'MODEL_UNAVAILABLE', message: 'Local model unavailable. Check Ollama and the configured models.' };
  return { code: 'ASSISTANT_ERROR', message: 'The assistant could not complete the request. Please try again.' };
};

export const chat = async (req, res) => {
  const controller = new AbortController();
  res.on('close', () => { if (!res.writableEnded) controller.abort(); });
  res.status(200).set({ 'Content-Type': 'application/x-ndjson; charset=utf-8', 'Cache-Control': 'no-store, no-transform', 'X-Accel-Buffering': 'no' });
  res.flushHeaders();
  const write = (event) => {
    if (!res.destroyed && !res.writableEnded) { res.write(`${JSON.stringify(event)}\n`); res.flush?.(); }
  };
  try {
    for await (const event of streamAssistant({ userId: req.user.id, message: req.body.message, history: req.body.history || [], signal: controller.signal })) write(event);
  } catch (error) {
    if (!controller.signal.aborted) write({ type: 'error', ...safeError(error) });
  } finally { if (!res.destroyed && !res.writableEnded) res.end(); }
};

export const clearHistory = (req, res) => {
  cancelUserChats(req.user.id);
  // No server-side chat history exists. The UI must also clear its own state.
  res.set('Cache-Control', 'no-store').json({ cleared: true, serverHistoryStored: false });
};
