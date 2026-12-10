'use client';

import { useAuth } from '@/lib/auth';
import { inr } from '@/lib/types';

/**
 * "Margin ₹12 (0.0%)" next to a quoted or final price (audit A4). Only for roles that may
 * see cost (Cost price View: Admin, Tech); Sales never sees it, and the API doesn't send
 * Sales the cost price anyway.
 */
export function Margin({ price, cost, bare }: { price: string | number | null | undefined; cost: string | number | null | undefined; /** no "Margin" word (under a Margin label) */ bare?: boolean }) {
  const { can } = useAuth();
  if (!can('costing.view') || price == null || price === '' || cost == null || cost === '') return null;
  const p = Number(price);
  const m = p - Number(cost);
  const pct = p ? (m / p) * 100 : 0;
  return (
    <span className={`margin ${m < 0 ? 'down' : m === 0 || pct < 1 ? 'flat' : 'up'}`}>
      {bare ? '' : 'Margin '}{inr(m)} ({pct.toFixed(1)}%){m < 0 ? ' · below cost' : ''}
    </span>
  );
}
