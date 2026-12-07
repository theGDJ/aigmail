import { Link } from 'react-router-dom';
import { formatDate, senderLabel } from '../utils/format.js';

export default function PinnedSection({ pins, selectedId, onUnpin, busyId }) {
  if (!pins.length) return null;
  return <section aria-labelledby="pinned-heading" className="sticky top-0 z-[1] border-b border-amber-300 bg-amber-50 shadow-sm">
    <div className="flex items-center justify-between px-4 py-2"><h2 id="pinned-heading" className="text-sm font-bold text-amber-900">📌 Pinned <span className="text-xs font-normal">({pins.length})</span></h2><span className="text-xs text-amber-800">Open before unpinning</span></div>
    <ul className="max-h-[35vh] overflow-y-auto">{pins.map((email) => <li key={email.id} className={`flex items-center gap-2 border-t border-amber-200 px-3 py-2 ${selectedId === email.id ? 'bg-amber-100' : ''}`}>
      <Link to={`/inbox/${email.id}`} className="min-w-0 flex-1 rounded p-1 focus-visible:outline focus-visible:outline-2 focus-visible:outline-amber-700">
        <span className="flex items-center gap-1.5"><span className="truncate text-sm font-semibold">{senderLabel(email)}</span>{!email.pinViewedAt && <span className="h-2 w-2 shrink-0 rounded-full bg-amber-600" aria-label="Not yet viewed" />}{email.pinSource === 'VIP' && <span className="chip bg-amber-200 text-amber-900">VIP</span>}<span className="ml-auto shrink-0 text-xs text-amber-800">{formatDate(email.receivedAt)}</span></span>
        <span className="block truncate text-xs text-slate-700">{email.subject}</span>
      </Link>
      <span title={!email.pinViewedAt ? 'Open this email first to unpin' : 'Unpin email'}><button type="button" className="btn-secondary px-2 py-1 text-xs" disabled={!email.pinViewedAt || busyId === email.id} aria-label={`Unpin ${email.subject}`} onClick={() => onUnpin(email.id)}>Unpin</button></span>
    </li>)}</ul>
  </section>;
}
