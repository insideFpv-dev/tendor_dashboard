'use client';

import { useRouter } from 'next/navigation';
import { useEffect } from 'react';
import { useAuth } from '@/lib/auth';

/** Home: each role's own starting page (My work arrives in a later phase). */
export default function Home() {
  const { user, can } = useAuth();
  const router = useRouter();
  useEffect(() => {
    if (!user) return;
    const to = can('bid_upload.view') ? '/bids'
      : can('tech_review.edit') || can('costing.edit') ? '/tech-desk'
        : can('tenders.view') || can('tec_team.view') ? '/evaluation'
          : can('customers.view') ? '/customers' : '/bids';
    router.replace(to);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user]);
  return <div style={{ color: 'var(--muted)' }}><span className="spin" /> Opening…</div>;
}
