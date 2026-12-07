import { useState } from 'react';
import { vipApi } from '../services/index.js';
import { useAsync } from '../hooks/index.js';
import { ErrorState, SectionTitle, Spinner } from './ui.jsx';
import { useToast } from '../context/ToastContext.jsx';

export default function VipContacts() {
  const { data, loading, error, reload } = useAsync(() => vipApi.contacts(), []);
  const [address, setAddress] = useState('');
  const [busy, setBusy] = useState(false);
  const toast = useToast();
  const add = async (event) => {
    event.preventDefault(); setBusy(true);
    try { await vipApi.add(address); setAddress(''); await reload(); toast.success('VIP added'); }
    catch (err) { toast.error(err.message); }
    finally { setBusy(false); }
  };
  const remove = async (id) => {
    setBusy(true);
    try { await vipApi.remove(id); await reload(); toast.success('VIP removed; existing pins remain'); }
    catch (err) { toast.error(err.message); }
    finally { setBusy(false); }
  };
  return <section className="card space-y-3 p-5" id="vip-contacts">
    <SectionTitle>VIP Contacts</SectionTitle>
    <p className="text-sm text-slate-500">New inbox emails from VIPs are pinned until you open and unpin them. Existing emails are not pinned retroactively.</p>
    {loading && !data ? <Spinner /> : error ? <ErrorState error={error} onRetry={() => reload()} /> : data && <>
      <p className="text-xs text-slate-500">{data.contacts.length} of {data.max} VIP contacts</p>
      <form onSubmit={add} className="flex flex-wrap gap-2">
        <label htmlFor="vip-email" className="sr-only">VIP email address</label>
        <input id="vip-email" className="input min-w-0 flex-1" type="email" maxLength={254} required placeholder="boss@example.com" value={address} onChange={(e) => setAddress(e.target.value)} />
        <button className="btn-primary" type="submit" disabled={busy || data.contacts.length >= data.max}>Add VIP</button>
      </form>
      {data.contacts.length ? <ul className="space-y-2">{data.contacts.map((contact) => <li className="flex items-center gap-2 rounded-lg bg-amber-50 p-2" key={contact.id}>
        <span className="min-w-0 flex-1 break-all text-sm">{contact.email}</span><button className="btn-ghost text-xs" type="button" disabled={busy} onClick={() => remove(contact.id)} aria-label={`Remove ${contact.email} from VIPs`}>Remove</button>
      </li>)}</ul> : <p className="text-sm text-slate-500">No VIP contacts yet.</p>}
    </>}
  </section>;
}
