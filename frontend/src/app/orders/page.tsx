'use client';

import { IconPlus } from '@tabler/icons-react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useState } from 'react';
import { AddOrderDialog } from '@/components/AddOrder';
import { Kpi, useLoad } from '@/components/ui';
import { useAuth } from '@/lib/auth';
import { fmtShort, ORDER_PILL, ORDER_STAGES, type OrderRow, type OrderStage, type WonBid } from '@/lib/types';

export default function OrdersPage() {
  return <Suspense><Orders /></Suspense>;
}

/** Supply orders (steps 11–16): won bids, their orders, ePBG, delivery, ATP, invoice and payment. */
function Orders() {
  const { can } = useAuth();
  const router = useRouter();
  const params = useSearchParams();
  const { data, error, reload } = useLoad<{ orders: OrderRow[]; waiting: WonBid[] }>('/orders');
  const [adding, setAdding] = useState<string | 'any' | null>(params.get('new'));
  const [stage, setStage] = useState<OrderStage | 'open' | 'all'>('open');
  const orders = data?.orders ?? [];
  const shown = orders.filter((o) => stage === 'all' || (stage === 'open' ? o.stage !== 'PAYMENT_RECEIVED' : o.stage === stage));
  const late = (d: number | null) => d != null && d < 0;

  return (
    <>
      <div className="ph">
        <div>
          <h1>Supply Orders</h1>
          <p>Won bids: supply order → ePBG and delivery → ATP → CRAC and invoice → payment → warranty.</p>
        </div>
        {can('supply_orders.edit') && <button type="button" className="btn pri" onClick={() => setAdding('any')}><IconPlus className="i" stroke={2} /> Add Supply Order</button>}
      </div>
      {error && <div className="alert bad" role="alert">{error}</div>}

      <div className="g g4">
        <Kpi label="Won, no order yet" value={data ? data.waiting.length : '…'} tone={data?.waiting.length ? 'bad' : undefined} />
        <Kpi label="In delivery" value={orders.filter((o) => o.stage === 'DELIVERY' || o.stage === 'SUPPLY_ORDER').length}
          note={`${orders.filter((o) => late(o.deliverByDays)).length} past deliver-by`} tone={orders.some((o) => late(o.deliverByDays)) ? 'bad' : undefined} />
        <Kpi label="Waiting for ATP" value={orders.filter((o) => o.stage === 'ATP').length} />
        <Kpi label="Invoice or payment due" value={orders.filter((o) => o.stage === 'COMPLETED' || o.stage === 'INVOICED').length}
          note={`${orders.filter((o) => o.stage !== 'SUPPLY_ORDER' && o.epbgDone === false).length} without ePBG`} />
      </div>

      {data && data.waiting.length > 0 && (
        <div className="card">
          <h2>Won Bids Waiting for Their Supply Order</h2>
          <ul className="list">
            {data.waiting.map((b) => (
              <li key={b.id}>
                <div className="grow"><Link href={`/tenders/${b.id}`}><b className="mono">{b.bidNo}</b></Link><span>{b.customerName ?? '—'} · {b.itemCategory} × {b.quantity ?? '—'}</span></div>
                {can('supply_orders.edit') && <button type="button" className="btn pri sm" onClick={() => setAdding(b.id)}>Enter supply order</button>}
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="card">
        <h2>
          Orders
          <span className="chips" role="group" aria-label="Filter by stage">
            {([['open', 'In progress'], ...ORDER_STAGES.map((s) => [s.id, s.label]), ['all', 'All']] as [OrderStage | 'open' | 'all', string][]).map(([k, l]) => (
              <button key={k} type="button" className="chip" aria-pressed={stage === k} onClick={() => setStage(k)}>{l}</button>
            ))}
          </span>
        </h2>
        {data && !shown.length ? <div className="empty"><h3>No orders here</h3><div>Orders appear once a won bid’s supply order is entered.</div></div> : (
          <div className="tw">
            <table>
              <thead><tr><th>Won bid</th><th>Customer · location</th><th>Order</th><th>Deliver by</th><th>Qty · lots</th><th>ePBG</th><th>Stage</th><th>Next</th></tr></thead>
              <tbody>
                {shown.map((o) => (
                  <tr key={o.id} onClick={() => router.push(`/orders/${o.id}`)} style={{ cursor: 'pointer' }}>
                    <td><Link className="t mono" href={`/tenders/${o.tender.id}`} onClick={(e) => e.stopPropagation()}>{o.tender.bidNo}</Link></td>
                    <td><b className="ink">{o.tender.customerName ?? o.tender.itemCategory ?? '—'}</b><span className="sub-line">{[o.deliveryCity, o.deliveryState].filter(Boolean).join(', ') || '—'}</span></td>
                    <td><span className="mono">{o.orderNo ?? '—'}</span><span className="sub-line">{fmtShort(o.orderDate, false)} · {o.daysToDeliver} days</span></td>
                    <td>
                      {fmtShort(o.deliverBy, false)}
                      {o.deliverByDays != null && <span className={`sub-line ${o.deliverByDays < 0 ? 'red' : o.deliverByDays <= 7 ? 'amber' : ''}`}>{o.deliverByDays < 0 ? `${-o.deliverByDays} days late` : `${o.deliverByDays} days left`}</span>}
                      {o.dispatchBy && o.dispatchByDays != null && <span className="sub-line">Dispatch by {fmtShort(o.dispatchBy, false)}</span>}
                    </td>
                    <td>{o.quantity ?? o.tender.quantity ?? '—'}{o.lots ? <span className="sub-line">{o.lotsDelivered ?? 0} of {o.lots} lots delivered</span> : null}</td>
                    <td>{o.stage === 'SUPPLY_ORDER' ? '—' : o.epbgDone ? <span className="pill p-good">Submitted</span> : <span className="pill p-warn">Pending</span>}</td>
                    <td><span className={ORDER_PILL[o.stage]}>{o.stageLabel}</span></td>
                    <td className="wrap">{o.next.text}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {adding && data && (
        <AddOrderDialog bids={data.waiting} tenderId={adding === 'any' ? undefined : adding}
          onClose={() => { setAdding(null); router.replace('/orders'); }}
          onSaved={(id) => { setAdding(null); reload(); router.push(`/orders/${id}`); }} />
      )}
    </>
  );
}
