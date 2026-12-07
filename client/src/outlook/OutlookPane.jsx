import { useEffect, useRef, useState } from 'react';
import axios from 'axios';

const MAX_BODY = 50000;
const TONES = ['PROFESSIONAL', 'FORMAL', 'CASUAL', 'FRIENDLY', 'SHORT'];
const officeError = (result) => result?.error?.message || 'Outlook could not read this message.';

function readMessage(item) {
  return new Promise((resolve, reject) => {
    if (!item?.body?.getAsync) return reject(new Error('Open an email in Outlook to use this add-in.'));
    item.body.getAsync(window.Office.CoercionType.Text, (result) => {
      if (result.status !== window.Office.AsyncResultStatus.Succeeded) return reject(new Error(officeError(result)));
      const body = result.value || '';
      const date = item.dateTimeCreated ? new Date(item.dateTimeCreated) : null;
      resolve({
        message: {
          subject: (item.subject || '').slice(0, 500),
          sender: (item.from?.emailAddress || '').slice(0, 500),
          senderName: (item.from?.displayName || '').slice(0, 500),
          body: body.slice(0, MAX_BODY),
          ...(date && !Number.isNaN(date.getTime()) ? { receivedAt: date.toISOString() } : {}),
          hasAttachments: Boolean(item.attachments?.length),
        },
        truncated: body.length > MAX_BODY,
      });
    });
  });
}

export default function OutlookPane() {
  const [status, setStatus] = useState('Connecting to Outlook…');
  const [ready, setReady] = useState(false);
  const [subject, setSubject] = useState('');
  const [consent, setConsent] = useState(false);
  const [analysis, setAnalysis] = useState(null);
  const [reply, setReply] = useState('');
  const [tone, setTone] = useState('PROFESSIONAL');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const generation = useRef(0);
  const token = useRef(null);
  const [signedIn, setSignedIn] = useState(false);
  const dialog = useRef(null);
  const replyItemId = useRef(null);

  useEffect(() => {
    let active = true;
    let mailbox;
    const onItemChanged = () => {
      generation.current += 1;
      replyItemId.current = null;
      setAnalysis(null); setReply(''); setError(''); setNotice(''); setBusy(false); setConsent(false);
      setSubject(mailbox?.item?.subject || '');
    };
    const script = document.createElement('script');
    script.src = 'https://appsforoffice.microsoft.com/lib/1/hosted/office.js';
    script.onload = () => {
      window.Office.onReady((info) => {
        if (!active) return;
        if (info.host !== window.Office.HostType.Outlook) { setStatus('Open this page from the Outlook add-in.'); return; }
        mailbox = window.Office.context.mailbox;
        if (!mailbox?.item) { setStatus('Open an email in Outlook to use this add-in.'); return; }
        setSubject(mailbox.item.subject || ''); setReady(true); setStatus('');
        if (window.Office.context.requirements.isSetSupported('Mailbox', '1.5')) {
          mailbox.addHandlerAsync(window.Office.EventType.ItemChanged, onItemChanged, () => {});
        }
      });
    };
    script.onerror = () => active && setStatus('Could not load Office.js. Check your network connection.');
    document.head.appendChild(script);
    return () => {
      active = false;
      if (mailbox && window.Office?.EventType?.ItemChanged) mailbox.removeHandlerAsync(window.Office.EventType.ItemChanged, { handler: onItemChanged }, () => {});
      dialog.current?.close();
      script.remove();
    };
  }, []);

  const signIn = () => {
    setError('');
    if (!window.Office.context.requirements.isSetSupported('DialogOrigin', '1.1')) { setError('This Outlook client cannot securely verify the sign-in dialog. Please use an updated Outlook client.'); return; }
    window.Office.context.ui.displayDialogAsync(`${window.location.origin}/outlook-auth`, { height: 60, width: 35 }, (result) => {
      if (result.status !== window.Office.AsyncResultStatus.Succeeded) { setError(officeError(result)); return; }
      dialog.current = result.value;
      dialog.current.addEventHandler(window.Office.EventType.DialogMessageReceived, (event) => {
        try {
          if (event.origin !== window.location.origin) throw new Error('Untrusted sign-in origin');
          const data = JSON.parse(event.message);
          if (data.type !== 'outlook-auth' || typeof data.token !== 'string') throw new Error('Invalid sign-in response');
          token.current = data.token; setSignedIn(true); setError(''); dialog.current?.close(); dialog.current = null;
        } catch { setError('Invalid sign-in response. Try again.'); }
      });
      dialog.current.addEventHandler(window.Office.EventType.DialogEventReceived, () => { dialog.current = null; });
    });
  };

  const run = async (action) => {
    if (!consent || busy) return;
    const current = ++generation.current;
    const item = window.Office.context.mailbox.item;
    const itemId = item?.itemId;
    if (!itemId) { setError('This Outlook item is not available. Open a saved email and try again.'); return; }
    setBusy(true); setError(''); setNotice('');
    if (action === 'analyze') setAnalysis(null); else setReply('');
    try {
      const { message, truncated } = await readMessage(item);
      if (current !== generation.current || window.Office.context.mailbox.item?.itemId !== itemId) return;
      const { data } = await axios.post(`/outlook-api/${action}`, { message, ...(action === 'reply' ? { tone } : {}) }, { headers: { Authorization: `Bearer ${token.current}` }, timeout: 60000 });
      if (current !== generation.current || window.Office.context.mailbox.item?.itemId !== itemId) return;
      if (action === 'analyze') setAnalysis(data); else { replyItemId.current = itemId; setReply(data.reply); }
      if (truncated || message.body.length > (action === 'analyze' ? 12000 : 8000)) {
        setNotice('Only part of this long message is used by some analysis engines. Review the original email.');
      }
    } catch (err) {
      if (current === generation.current) {
        if (err.response?.status === 401) { token.current = null; setSignedIn(false); setError('Your add-in session expired. Sign in again.'); }
        else setError(err.response?.data?.error?.message || err.message);
      }
    } finally { if (current === generation.current) setBusy(false); }
  };

  const openReply = () => {
    const item = window.Office?.context?.mailbox?.item;
    if (!reply.trim() || !item?.displayReplyForm) return;
    if (!replyItemId.current || item.itemId !== replyItemId.current) { setReply(''); setError('The selected message changed. Generate a new reply.'); return; }
    // Outlook expects HTML here: escape the editable plain text before insertion.
    const html = reply.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/\r?\n/g, '<br>');
    try { item.displayReplyForm(html); }
    catch (err) { setError(`Could not open Outlook reply: ${err.message}`); }
  };

  return <main className="mx-auto max-w-xl space-y-4 p-4 text-sm text-slate-800">
    <header><h1 className="text-lg font-bold">AI Mail Summarizer</h1><p className="text-xs text-slate-500">Outlook · selected message</p></header>
    {status && <p role="status" className="rounded-lg bg-slate-100 p-3">{status}</p>}
    {ready && <>
      <p className="break-words font-semibold">{subject || '(No subject)'}</p>
      <p className="rounded-lg bg-amber-50 p-3 text-xs text-amber-900">When you choose an action, the selected email text and sender details are sent to this app’s server and, if configured, its external AI provider. Attachments are not sent. Results are not saved by this add-in. Review all AI output.</p>
      <div><button type="button" className="btn-secondary" onClick={signIn}>{signedIn ? 'Sign in again' : 'Sign in to the app'}</button><p className="mt-1 text-xs text-slate-500">Uses your existing app account, not Microsoft sign-in. Sessions last 15 minutes.</p></div>
      <label className="flex items-start gap-2"><input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} className="mt-1" /><span>I agree to process this message.</span></label>
      <div className="flex flex-wrap gap-2"><button type="button" className="btn-primary" disabled={!signedIn || !consent || busy} onClick={() => run('analyze')}>Analyze email</button>
      <select aria-label="Reply tone" className="input w-auto" value={tone} onChange={(e) => setTone(e.target.value)}>{TONES.map((t) => <option key={t} value={t}>{t.toLowerCase()}</option>)}</select>
      <button type="button" className="btn-secondary" disabled={!signedIn || !consent || busy} onClick={() => run('reply')}>Draft reply</button></div>
      {busy && <p role="status">Processing…</p>}
      {error && <div role="alert" className="rounded-lg bg-rose-50 p-3 text-rose-800">{error}</div>}
      {notice && <p role="status" className="rounded-lg bg-amber-50 p-3">{notice}</p>}
      {analysis && <section className="space-y-3 rounded-lg border border-slate-200 p-3">
        <div><h2 className="font-bold">Summary</h2><p className="whitespace-pre-wrap">{analysis.analysis.summary}</p><p className="mt-1 text-xs text-slate-500">Engine: {analysis.engine}{analysis.fallbackReason ? ` (fallback: ${analysis.fallbackReason})` : ''}</p></div>
        <p><strong>Priority:</strong> {analysis.analysis.priority} · <strong>Risk:</strong> {analysis.analysis.risk_level}</p>
        <List title="Key points" items={analysis.analysis.key_points} />
        <List title="Action items" items={analysis.analysis.action_items.map((a) => `${a.task}${a.deadline_text ? ` — ${a.deadline_text}` : ''}`)} />
        <List title="Deadlines" items={analysis.analysis.deadlines.map((d) => `${d.description}${d.date_text ? ` — ${d.date_text}` : ''}`)} />
        <List title="Risk signals (not proof)" items={analysis.analysis.risk_reasons} />
      </section>}
      {reply && <section className="space-y-2"><label htmlFor="reply" className="font-bold">Review and edit your reply</label><textarea id="reply" className="input min-h-40 w-full" value={reply} onChange={(e) => setReply(e.target.value)} /><button type="button" className="btn-secondary" onClick={openReply} disabled={!reply.trim()}>Open Outlook reply</button><p className="text-xs text-slate-500">Opens a reply for review; it does not send it.</p></section>}
    </>}
  </main>;
}
function List({ title, items }) { return items?.length ? <div><h3 className="font-semibold">{title}</h3><ul className="list-disc pl-5">{items.map((item, i) => <li key={i}>{item}</li>)}</ul></div> : null; }
