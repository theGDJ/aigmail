import { useState } from 'react';
import { assistantApi } from '../services/index.js';
import { useAssistantStatus, notifyAssistantChange } from '../hooks/useAssistantStatus.js';
import { useToast } from '../context/ToastContext.jsx';
import { SectionTitle, Spinner } from './ui.jsx';

export default function AssistantSettings() {
  const { data: status, loading, error, reload } = useAssistantStatus();
  const [busy, setBusy] = useState(false);
  const toast = useToast();
  const reindex = async () => {
    setBusy(true);
    try { await assistantApi.reindex(); notifyAssistantChange(); await reload(); toast.success('Assistant indexing started'); }
    catch (err) { toast.error(err.message); }
    finally { setBusy(false); }
  };
  const disable = async () => {
    if (!window.confirm('Disable Mail Assistant and delete your local email index? Chat shown in this browser will also be cleared.')) return;
    setBusy(true);
    try { await assistantApi.disable(); notifyAssistantChange(true); await reload(); toast.success('Assistant disabled and index deleted'); }
    catch (err) { toast.error(err.message); }
    finally { setBusy(false); }
  };
  return <section id="mail-assistant" className="card space-y-3 p-5">
    <SectionTitle>Mail Assistant</SectionTitle>
    <p className="text-sm text-slate-600">Ask questions about your synced mail using locally hosted models. The assistant is read-only and stores its email index on this server.</p>
    <p className="text-xs text-slate-500">Your chat is kept only in this browser tab. Existing summary features may use a separately configured AI provider.</p>
    {loading && !status ? <Spinner /> : error ? <div role="alert" className="text-sm text-rose-700">{error} <button className="underline" onClick={() => reload().catch(() => {})} type="button">Retry</button></div> : status && <>
      <p className="text-sm" role="status">{!status.enabled ? 'Disabled' : status.status === 'indexing' || status.status === 'queued' ? `Setting up your assistant, indexing ${status.processed} of ${status.total} emails` : status.status === 'error' ? `Indexing failed: ${status.error || 'Check the local model and retry.'}` : 'Ready'}</p>
      <div className="flex flex-wrap gap-2">
        <button className="btn-secondary" type="button" disabled={busy} onClick={reindex}>{status.enabled ? 'Reindex emails' : 'Enable and index emails'}</button>
        {status.enabled && <button className="btn-secondary text-rose-700" type="button" disabled={busy} onClick={disable}>Disable and delete index</button>}
      </div>
      {status.status === 'error' && <p className="text-xs text-amber-800">Check that Ollama and the configured local models are running, then retry indexing.</p>}
    </>}
  </section>;
}
