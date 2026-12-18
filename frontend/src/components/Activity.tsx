/** Who did what on a bid or supply order, newest first (tender page and order page). */
import { fmtShort, waited } from '@/lib/types';

export interface ActivityRow { id: string; action: string; createdAt: string; user: { name: string } | null; details?: unknown }

const ACTION_TEXT: Record<string, string> = {
  CREATED: 'created this bid', STEP_DONE: 'finished a step', DOCUMENTS_UPLOADED: 'uploaded documents', DRIVE_FOLDER_LINKED: 'linked a Google Drive folder', ITEMS_UPDATED: 'updated the items',
  CORRIGENDUM: 'added a corrigendum', QUERY_RECEIVED: 'added a buyer query', QUERY_REPLIED: 'replied to a query', REPRESENTATION_FILED: 'filed a representation',
  RA_SAVED: 'saved the reverse auction', MATCHING_OFFER: 'recorded a matching offer', OWNER_CHANGED: 'changed the owner',
  CO_WORKERS_CHANGED: 'changed the team members', TECH_ASSIGNED: 'assigned the Tech desk work', CANCELLED: 'marked it cancelled by the buyer',
  NO_BID: 'marked it no-bid', CORRECTED: 'corrected a step', STEP_CORRECTED: 'corrected a finished step',
  // Supply order
  ORDER_UPDATED: 'updated the supply order', ORDER_DOCUMENTS: 'uploaded order documents', DOCUMENT_REMOVED: 'removed a document',
  DELIVERY_QUANTITIES: 'updated the delivered quantities', LOT_ADDED: 'added a delivery lot', LOT_UPDATED: 'updated a delivery lot',
  DELIVERY_EXTENSION: 'recorded a delivery extension', QUANTITY_CHANGED: 'changed the order quantity', ATP_SAVED: 'saved the ATP details',
  PERF_CERT_REQUESTED: 'asked the buyer for the performance certificate', EPBG_UPDATED: 'updated the ePBG', INVOICE_UPDATED: 'updated the invoice',
};

const text = (a: ActivityRow) => {
  const d = (a.details ?? {}) as { step?: number; title?: string };
  if (a.action === 'STEP_DONE') {
    if (!d.title) return 'finished a step';
    const keep = /^[A-Z]{2}|^e[A-Z]/.test(d.title); // TEC team, ATP, CRAC…, ePBG
    return `finished ${keep ? d.title : d.title.charAt(0).toLowerCase() + d.title.slice(1)}`;
  }
  return ACTION_TEXT[a.action] ?? a.action.toLowerCase().replace(/_/g, ' ');
};

export function Activity({ logs }: { logs: ActivityRow[] }) {
  return (
    <div className="card">
      <h2>Activity</h2>
      <ul className="act">
        {logs.map((a) => (
          <li key={a.id}><b>{a.user?.name ?? 'System'}</b> {text(a)} · <span className="muted">{waited(a.createdAt) === 'Today' ? fmtShort(a.createdAt) : `${waited(a.createdAt)} ago`}</span></li>
        ))}
      </ul>
    </div>
  );
}
