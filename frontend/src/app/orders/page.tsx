'use client';

import { IconPlus } from '@tabler/icons-react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useState } from 'react';
import { AddOrderDialog } from '@/components/AddOrder';
import { ListHead, ListView, Who } from '@/components/ListView';
import { useLoad } from '@/components/ui';
import { useAuth } from '@/lib/auth';
import { fmtShort, ORDER_STAGES, type OrderRow, type WonBid } from '@/lib/types';

export default function OrdersPage() {
  return <Suspense><Orders /></Suspense>;
}

/** Supply orders (steps 11–16) as an ERP list view; won bids still without an order are listed above. */
function Orders() {
  const { can } = useAuth();
  const router = useRouter();
  const params = useSearchParams();
  const { data, error, reload } = useLoad<{ orders: OrderRow[]; waiting: WonBid[] }>('/orders');
  const [adding, setAdding] = useState<string | 'any' | null>(params.get('new'));
  const now = Date.now();
  const stageLabel = (o: OrderRow): [string, string] => {
    if (o.stage === 'PAYMENT_RECEIVED') return [o.warrantyEndsOn && new Date(o.warrantyEndsOn).getTime() > now ? 'Paid · in warranty' : 'Paid', 'st-green'];
    if (o.stage === 'DELIVERY') return [o.lots && o.lots > 1 ? `Delivery · lot ${Math.min((o.lotsDelivered ?? 0) + 1, o.lots)} of ${o.lots}` : 'Delivery', 'st-blue'];
    if (o.stage === 'ATP') return ['ATP', 'st-purple'];
    if (o.stage === 'COMPLETED') return ['CRAC & invoice', 'st-orange'];
    if (o.stage === 'INVOICED') return ['Payment due', 'st-orange'];
    return ['Supply order', 'st-grey'];
  };
  const epbgDue = (o: OrderRow) => o.stage !== 'SUPPLY_ORDER' && o.epbgDone === false;

  return (
    <>
      <ListHead title="Supply Orders" sub="Every order is linked to a won bid">
        {can('supply_orders.edit') && <button type="button" className="btn pri" onClick={() => setAdding('any')}><IconPlus className="i" stroke={2} /> Add Supply Order</button>}
      </ListHead>
      {error && <div className="alert bad" role="alert">{error}</div>}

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

      <ListView<OrderRow>
        rows={data?.orders ?? null}
        rowKey={(o) => o.id}
        href={(o) => `/orders/${o.id}`}
        sections={[
          {
            title: 'Stage',
            items: [
              { key: 'all', label: 'All', match: () => true },
              { key: 'open', label: 'In Progress', match: (o) => o.stage !== 'PAYMENT_RECEIVED' },
              { key: 'so', label: 'Supply Order', match: (o) => o.stage === 'SUPPLY_ORDER' },
              { key: 'epbg', label: 'ePBG', match: epbgDue },
              { key: 'del', label: 'Delivery', match: (o) => o.stage === 'DELIVERY' },
              { key: 'atp', label: 'ATP', match: (o) => o.stage === 'ATP' },
              { key: 'crac', label: 'CRAC & Invoice', match: (o) => o.stage === 'COMPLETED' },
              { key: 'inv', label: 'Payment Due', match: (o) => o.stage === 'INVOICED' },
              { key: 'paid', label: 'Paid', match: (o) => o.stage === 'PAYMENT_RECEIVED' },
            ],
          },
          {
            title: 'Needs Attention',
            items: [
              { key: 'epbgdue', label: 'ePBG Due', match: epbgDue },
              { key: 'bom', label: 'BOM Not Linked', match: (o) => !o.erpBomName && (o.stage === 'SUPPLY_ORDER' || o.stage === 'DELIVERY') },
              { key: 'late', label: 'Late · LD Risk', match: (o) => o.deliverByDays != null && o.deliverByDays < 0 },
            ],
          },
          {
            title: 'Warranty',
            items: [{ key: 'w90', label: 'Ends in 90 Days', match: (o) => !!o.warrantyEndsOn && new Date(o.warrantyEndsOn).getTime() > now && new Date(o.warrantyEndsOn).getTime() - now <= 90 * 86_400_000 }],
          },
        ]}
        filters={[
          { key: 'no', label: 'Supply Order No', kind: 'text', value: (o) => [o.orderNo, o.gemContractNo, o.tender.bidNo] },
          { key: 'cust', label: 'Customer', kind: 'text', value: (o) => [o.tender.customerName, o.deliveryCity] },
          { key: 'stage', label: 'Stage', kind: 'select', options: ORDER_STAGES.map((s) => ({ value: s.id, label: s.label })), match: (o, v) => o.stage === v },
        ]}
        sort={{ label: 'Deliver by', value: (o) => o.deliverBy }}
        columns={[
          { key: 'cust', label: 'Customer', title: true, render: (o) => o.tender.customerName ?? o.tender.itemCategory ?? '—' },
          { key: 'stage', label: 'Stage', render: (o) => { const [l, c] = stageLabel(o); return <><span className={`st ${c}`}>{l}</span>{epbgDue(o) && <span className="st st-orange" style={{ marginLeft: 4 }}>ePBG due</span>}</>; } },
          { key: 'so', label: 'Supply Order', render: (o) => <span className="mono">{o.orderNo ?? '—'}</span> },
          { key: 'bid', label: 'Bid', render: (o) => <Link className="mono ul" href={`/tenders/${o.tender.id}`} onClick={(e) => e.stopPropagation()}>{o.tender.bidNo}</Link> },
          { key: 'by', label: 'Deliver by', render: (o) => <>{fmtShort(o.deliverBy, false)}{o.deliverByDays != null && <span className={`sub-line ${o.deliverByDays < 0 ? 'red' : o.deliverByDays <= 7 ? 'amber' : ''}`}>{o.deliverByDays < 0 ? `${-o.deliverByDays} days late` : `${o.deliverByDays} days left`}</span>}</> },
          { key: 'qty', label: 'Qty', num: true, render: (o) => o.quantity ?? o.tender.quantity ?? '—' },
          { key: 'bom', label: 'Final BOM', render: (o) => (o.erpBomName ? (o.erpLink ? <a className="mono ul" href={o.erpLink} target="_blank" rel="noreferrer" onClick={(e) => e.stopPropagation()}>{o.erpBomName}</a> : <span className="mono">{o.erpBomName}</span>) : <span className="st st-red">Not linked</span>) },
          { key: 'who', label: 'Assigned', render: (o) => <Who name={o.tender.owner?.name} /> },
        ]}
        empty={<><h3>No orders here</h3><div>Orders appear once a won bid’s supply order is entered.</div></>}
      />

      {adding && data && (
        <AddOrderDialog bids={data.waiting} tenderId={adding === 'any' ? undefined : adding}
          onClose={() => { setAdding(null); router.replace('/orders'); }}
          onSaved={(id) => { setAdding(null); reload(); router.push(`/orders/${id}`); }} />
      )}
    </>
  );
}
