import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { assistantApi } from '../services/index.js';
import { streamAssistant } from '../services/assistantStream.js';
import { useAssistantStatus, notifyAssistantChange } from '../hooks/useAssistantStatus.js';
import { formatDate } from '../utils/format.js';
import { Spinner } from './ui.jsx';

const STARTERS = ["Summarize today's unread emails", 'Any emails from my VIPs?', 'What needs a reply?'];

export default function MailAssistant() {
  const [open, setOpen] = useState(false);
  const [turns, setTurns] = useState([]);
  const [question, setQuestion] = useState('');
  const [busy, setBusy] = useState(false);
  const [actionBusy, setActionBusy] = useState(false);
  const [error, setError] = useState('');
  const { data: status, loading, error: statusError, reload } = useAssistantStatus(open);
  const current = useRef(null);
  const serial = useRef(0);
  const scroll = useRef(null);

  const stopAndForget = useCallback(() => {
    serial.current += 1;
    current.current?.abort(); current.current = null;
    setBusy(false); setTurns([]); setQuestion(''); setError('');
  }, []);
  useEffect(() => {
    const handler = (event) => { if (event.detail?.disabled) stopAndForget(); };
    window.addEventListener('assistant:change', handler);
    return () => { window.removeEventListener('assistant:change', handler); current.current?.abort(); serial.current += 1; };
  }, [stopAndForget]);
  useEffect(() => {
    if (open && status && !status.enabled) stopAndForget();
  }, [open, status?.enabled, stopAndForget]);
  useEffect(() => { if (scroll.current) scroll.current.scrollTop = scroll.current.scrollHeight; }, [turns, open]);

  const enable = async () => {
    setActionBusy(true); setError('');
    try { await assistantApi.reindex(); notifyAssistantChange(); await reload(); }
    catch (err) { setError(err.message); }
    finally { setActionBusy(false); }
  };
  const clear = async () => {
    stopAndForget(); setActionBusy(true);
    try { await assistantApi.clearHistory(); }
    catch (err) { setError(`Local chat was cleared, but the server could not cancel other active streams: ${err.message}`); }
    finally { setActionBusy(false); }
  };
  const ask = async (value) => {
    const message = value.trim();
    if (!message || message.length > 2000 || current.current || actionBusy || !status?.enabled || status.status !== 'ready') return;
    const id = ++serial.current;
    const history = turns.filter((turn) => turn.state === 'done').flatMap((turn) => [
      { role: 'user', content: turn.question }, { role: 'assistant', content: turn.answer.slice(0, 4000) },
    ]).slice(-12);
    const controller = new AbortController(); current.current = controller;
    setQuestion(''); setError(''); setBusy(true);
    setTurns((prev) => [...prev, { id, question: message, answer: '', citations: [], state: 'streaming' }]);
    const update = (patch) => setTurns((prev) => prev.map((turn) => turn.id === id ? { ...turn, ...patch(turn) } : turn));
    try {
      for await (const event of streamAssistant(message, history, controller.signal)) {
        if (id !== serial.current) return;
        if (event.type === 'sources') update(() => ({ citations: event.citations || [], partial: Boolean(event.partial) }));
        if (event.type === 'delta') update((turn) => ({ answer: turn.answer + event.text }));
      }
      if (id === serial.current) update(() => ({ state: 'done' }));
    } catch (err) {
      if (id !== serial.current) return;
      if (controller.signal.aborted || err.name === 'AbortError' || err.code === 'STOPPED') update(() => ({ state: 'stopped' }));
      else { update(() => ({ state: 'error' })); setError(err instanceof TypeError ? 'Could not reach the app server. Check your connection and try again.' : (err.message || 'The assistant could not complete the request.')); }
    } finally {
      if (id === serial.current) { current.current = null; setBusy(false); }
    }
  };
  const ready = Boolean(status?.enabled && status.status === 'ready' && !statusError);
  const progress = status?.status === 'indexing' || status?.status === 'queued';

  return <div className="fixed bottom-4 right-4 z-40">
    {open && <section id="mail-assistant-panel" role="dialog" aria-labelledby="mail-assistant-title" onKeyDown={(event) => { if (event.key === 'Escape') setOpen(false); }} className="mb-3 flex h-[min(38rem,calc(100dvh-6rem))] w-[min(25rem,calc(100vw-2rem))] flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl">
      <header className="flex items-center gap-3 border-b border-slate-100 bg-brand-700 px-4 py-3 text-white">
        <span aria-hidden="true" className="text-xl">✦</span><div className="min-w-0 flex-1"><h2 id="mail-assistant-title" className="text-sm font-bold">Mail Assistant</h2><p className="text-xs text-brand-100">Local models · read-only</p></div>
        <button type="button" className="rounded px-2 py-1 text-xs hover:bg-brand-600 focus-visible:outline focus-visible:outline-2" onClick={clear} disabled={actionBusy} title="Clear chat history">Clear chat</button>
        <button type="button" className="rounded px-2 py-1 hover:bg-brand-600 focus-visible:outline focus-visible:outline-2" aria-label="Close Mail Assistant" onClick={() => setOpen(false)}>✕</button>
      </header>
      <div ref={scroll} className="min-h-0 flex-1 space-y-4 overflow-y-auto bg-slate-50 p-4">
        {(!status && loading) || (!status && !statusError) ? <p role="status" className="flex items-center gap-2 text-sm text-slate-500"><Spinner /> Checking assistant…</p> : null}
        {statusError && <div role="alert" className="rounded-lg bg-rose-50 p-3 text-sm text-rose-700">Could not load assistant status: {statusError} <button className="underline" type="button" onClick={() => reload().catch(() => {})}>Retry</button></div>}
        {status && !status.enabled && !statusError && <div className="space-y-3 rounded-xl border border-brand-100 bg-white p-4">
          <h3 className="font-bold text-slate-900">Your inbox, with a little help</h3>
          <p className="text-sm text-slate-600">Enable Mail Assistant to index your synced emails on this server. It uses local models and cannot send or change mail.</p>
          <p className="text-xs text-slate-500">Start Ollama and download the models first. The index contains sensitive email text; protect this server.</p>
          <button type="button" className="btn-primary" disabled={actionBusy} onClick={enable}>Enable and index emails</button>
        </div>}
        {status?.enabled && progress && <div role="status" className="rounded-xl border border-brand-100 bg-white p-4"><p className="flex items-center gap-2 text-sm font-semibold"><Spinner /> Setting up your assistant, indexing {status.processed} of {status.total} emails</p><p className="mt-1 text-xs text-slate-500">This runs in the background. You can close this panel.</p></div>}
        {status?.enabled && status.status === 'error' && <div role="alert" className="space-y-2 rounded-xl bg-amber-50 p-4 text-sm text-amber-900"><p>{status.error || 'Indexing failed.'}</p><p className="text-xs">Start Ollama with the configured models, then retry.</p><button type="button" className="btn-secondary" disabled={actionBusy} onClick={enable}>Retry indexing</button></div>}
        {ready && turns.length === 0 && <div className="space-y-3"><div className="rounded-xl bg-white p-4 text-sm text-slate-600 shadow-sm"><p className="font-semibold text-slate-900">What can I help you find?</p><p className="mt-1">Ask about your synced email or a general question. Verify important answers against the sources.</p></div>
          <div className="space-y-2">{STARTERS.map((starter) => <button key={starter} type="button" className="block w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-left text-xs text-slate-700 hover:border-brand-300" disabled={busy || actionBusy} onClick={() => ask(starter)}>{starter} <span aria-hidden="true" className="float-right">↗</span></button>)}</div>
        </div>}
        {turns.map((turn) => <div key={turn.id} className="space-y-2">
          <div className="ml-8 rounded-2xl rounded-br-sm bg-brand-700 px-3 py-2 text-sm text-white"><p className="whitespace-pre-wrap break-words">{turn.question}</p></div>
          <div className="mr-4 rounded-2xl rounded-bl-sm border border-slate-100 bg-white px-3 py-3 text-sm text-slate-700 shadow-sm">
            {turn.answer ? <p className="whitespace-pre-wrap break-words">{turn.answer}</p> : turn.state === 'streaming' ? <p className="flex items-center gap-2 text-slate-500"><Spinner /> Thinking…</p> : null}
            {turn.state === 'stopped' && <p className="mt-2 text-xs text-slate-500">Generation stopped.</p>}
            {turn.state === 'error' && <p className="mt-2 text-xs text-rose-700">Response incomplete.</p>}
            {turn.citations.length > 0 && <div className="mt-3 space-y-1.5"><p className="text-xs font-semibold text-slate-500">Sources{turn.partial ? ' (sample)' : ''}</p><div className="flex flex-wrap gap-1.5">{turn.citations.map((source) => <Link key={source.emailId} to={`/inbox/${encodeURIComponent(source.emailId)}`} onClick={() => setOpen(false)} className="rounded-lg border border-brand-200 bg-brand-50 px-2 py-1 text-xs text-brand-800 hover:bg-brand-100" title={`${source.sender} · ${formatDate(source.date, { relative: false })}`}><span className="font-semibold">{source.subject || '(No subject)'}</span><span className="block text-[11px]">{source.sender} · {formatDate(source.date, { relative: false })}</span></Link>)}</div></div>}
          </div>
        </div>)}
        {error && <p role="alert" className="rounded-lg bg-rose-50 p-3 text-xs text-rose-800">{error}</p>}
      </div>
      <footer className="border-t border-slate-100 bg-white p-3">
        <div role="status" className="mb-2 text-xs text-slate-500">{busy ? 'Generating a response…' : 'AI can make mistakes. Check the original email.'}</div>
        <form onSubmit={(event) => { event.preventDefault(); ask(question); }} className="flex items-end gap-2">
          <label htmlFor="assistant-question" className="sr-only">Ask Mail Assistant</label>
          <textarea id="assistant-question" className="input min-h-[2.75rem] max-h-28 flex-1 resize-y text-sm" rows={2} maxLength={2000} placeholder={ready ? 'Ask about your emails…' : 'Assistant is not ready'} value={question} onChange={(event) => setQuestion(event.target.value)} disabled={!ready || busy || actionBusy} />
          {busy ? <button type="button" className="btn-secondary" onClick={() => current.current?.abort()}>Stop generating</button> : <button type="submit" className="btn-primary" disabled={!ready || !question.trim() || actionBusy}>Send</button>}
        </form>
        <div className="mt-2 text-right"><Link to="/settings#mail-assistant" onClick={() => setOpen(false)} className="text-xs text-brand-700 hover:underline">Assistant settings</Link></div>
      </footer>
    </section>}
    <button type="button" aria-expanded={open} aria-controls="mail-assistant-panel" onClick={() => setOpen((value) => !value)} className="ml-auto flex items-center gap-2 rounded-full bg-brand-700 px-4 py-3 text-sm font-semibold text-white shadow-lg transition hover:bg-brand-800 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-700"><span aria-hidden="true">✦</span> {open ? 'Close assistant' : 'Mail Assistant'}</button>
  </div>;
}
