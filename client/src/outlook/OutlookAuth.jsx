import { useEffect, useState } from 'react';
import api from '../services/api.js';

// This is a top-level Office dialog, not an Outlook iframe. Google redirects
// back to CLIENT_ORIGIN; sessionStorage retains the marker through that trip.
export default function OutlookAuth() {
  const [status, setStatus] = useState('Checking your session…');
  const [available, setAvailable] = useState(false);
  const [demo, setDemo] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    sessionStorage.setItem('outlook-auth-dialog', '1');
    let active = true;
    const finish = async () => {
      try {
        await api.get('/auth/me'); // also sets the readable CSRF cookie
        const { data } = await api.post('/outlook/token');
        if (!window.Office?.context?.ui?.messageParent) throw new Error('This sign-in page must be opened from the Outlook add-in.');
        sessionStorage.removeItem('outlook-auth-dialog');
        window.Office.context.ui.messageParent(JSON.stringify({ type: 'outlook-auth', token: data.token }), { targetOrigin: window.location.origin });
        if (active) setStatus('Signed in. You can close this window.');
      } catch (err) {
        if (!active) return;
        if (err.status !== 401) { setStatus(err.message); return; }
        try {
          const { data } = await api.get('/auth/status', { baseURL: '/' });
          if (active) { setAvailable(data.googleOAuthEnabled); setDemo(data.demoLoginEnabled); setStatus('Sign in to your existing app account to continue.'); }
        } catch { if (active) setStatus('Could not reach the app server.'); }
      }
    };
    const script = document.createElement('script');
    script.src = 'https://appsforoffice.microsoft.com/lib/1/hosted/office.js';
    script.onload = () => window.Office.onReady(finish);
    script.onerror = () => active && setStatus('Could not load Office.js.');
    document.head.appendChild(script);
    return () => { active = false; script.remove(); };
  }, []);
  const demoLogin = async () => {
    setBusy(true);
    try { await api.post('/auth/demo'); window.location.assign('/outlook-auth'); }
    catch (err) { setStatus(err.message); setBusy(false); }
  };
  return <main className="mx-auto max-w-md space-y-4 p-5"><h1 className="text-lg font-bold">Sign in to AI Mail Summarizer</h1><p role="status">{status}</p>
    {available && <a className="btn-primary" href="/auth/google">Continue with Google</a>}
    {demo && <div><button className="btn-secondary" type="button" disabled={busy} onClick={demoLogin}>Use demo account</button><p className="mt-1 text-xs text-amber-800">Demo is shared; use only non-sensitive test messages.</p></div>}
    <p className="text-xs text-slate-500">Microsoft sign-in is not yet supported. Your app account is separate from your Outlook account.</p>
  </main>;
}
