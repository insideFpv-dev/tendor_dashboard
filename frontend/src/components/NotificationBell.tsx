'use client';

import { IconBell, IconX } from '@tabler/icons-react';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { io } from 'socket.io-client';
import { api, API_URL, getToken } from '@/lib/api';
import { fmtDateTime } from '@/lib/types';

interface Notification {
  id: string;
  tenderId: string | null;
  message: string;
  readAt: string | null;
  createdAt: string;
}

/** Harbor icon button with unread dot, a dropdown card, and a toast for live notifications. */
export function NotificationBell() {
  const [items, setItems] = useState<Notification[]>([]);
  const [open, setOpen] = useState(false);
  const [toast, setToast] = useState<Notification | null>(null);

  useEffect(() => {
    const token = getToken();
    if (!token) return;
    api<Notification[]>('/notifications').then(setItems).catch(() => {});

    const socket = io(API_URL, { auth: { token } });
    socket.on('notification', (n: Notification) => {
      setItems((prev) => [n, ...prev]);
      setToast(n);
      setTimeout(() => setToast(null), 6000);
    });
    return () => {
      socket.disconnect();
    };
  }, []);

  const unread = items.filter((n) => !n.readAt).length;

  async function markRead(n: Notification) {
    setOpen(false);
    if (n.readAt) return;
    await api(`/notifications/${n.id}/read`, { method: 'PATCH' }).catch(() => {});
    setItems((prev) => prev.map((x) => (x.id === n.id ? { ...x, readAt: new Date().toISOString() } : x)));
  }

  return (
    <>
      <div className="pos">
        <button
          type="button"
          className="ib"
          aria-label={`Notifications, ${unread} unread`}
          aria-expanded={open}
          onClick={() => setOpen(!open)}
        >
          <IconBell className="i" stroke={1.8} />
          {unread > 0 && <span className="dot" />}
        </button>

        {open && (
          <div className="card dd">
            <div className="hd">
              <h3>Notifications</h3>
              {unread > 0 && <span className="pill p-info">{unread} unread</span>}
            </div>
            <div className="bd">
              {items.length === 0 && <div className="it">No notifications yet</div>}
              {items.map((n) => (
                <Link
                  key={n.id}
                  href={n.tenderId ? `/tenders/${n.tenderId}` : '#'}
                  onClick={() => markRead(n)}
                  className={`it ${n.readAt ? '' : 'unread'}`}
                >
                  {n.readAt ? n.message : <b>{n.message}</b>}
                  <span>{n.readAt ? '' : 'Unread · '}{fmtDateTime(n.createdAt)}</span>
                </Link>
              ))}
            </div>
          </div>
        )}
      </div>

      {toast && (
        <div className="card toast" role="status" aria-live="polite">
          <div className="row">
            <b style={{ color: 'var(--ink)' }}>New notification</b>
            <button type="button" className="btn ghost sm" aria-label="Close" onClick={() => setToast(null)}>
              <IconX className="i" stroke={1.8} />
            </button>
          </div>
          <p style={{ margin: '6px 0 10px' }}>{toast.message}</p>
          {toast.tenderId && (
            <Link className="btn pri sm" href={`/tenders/${toast.tenderId}`}>Open tender</Link>
          )}
        </div>
      )}
    </>
  );
}
