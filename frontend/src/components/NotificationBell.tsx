'use client';

import { IconBell, IconChecks, IconTrash, IconX } from '@tabler/icons-react';
import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { io } from 'socket.io-client';
import { api, apiUrl } from '@/lib/api';
import { usePopover } from '@/lib/popover';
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
  const { open, toggle: setOpen, ref } = usePopover('notifications');
  const [toast, setToast] = useState<Notification | null>(null);

  const load = useCallback(() => {
    api<Notification[]>('/notifications').then(setItems).catch(() => {});
  }, []);

  useEffect(() => {
    load();

    const socket = io(apiUrl(), { withCredentials: true }); // signed in by the httpOnly session cookie
    socket.on('notification', (n: Notification) => {
      setItems((prev) => [n, ...prev]);
      setToast(n);
      setTimeout(() => setToast(null), 6000);
    });
    return () => {
      socket.disconnect();
    };
  }, [load]);

  const unread = items.filter((n) => !n.readAt).length;

  async function markRead(n: Notification) {
    setOpen(false);
    if (n.readAt) return;
    await api(`/notifications/${n.id}/read`, { method: 'PATCH' }).catch(() => {});
    setItems((prev) => prev.map((x) => (x.id === n.id ? { ...x, readAt: new Date().toISOString() } : x)));
  }

  async function markAllRead() {
    const now = new Date().toISOString();
    setItems((prev) => prev.map((x) => (x.readAt ? x : { ...x, readAt: now })));
    await api('/notifications/read-all', { method: 'PATCH' }).catch(load);
  }

  async function clearAll() {
    if (!window.confirm('Remove all your notifications? This cannot be undone.')) return;
    setItems([]);
    await api('/notifications', { method: 'DELETE' }).catch(load);
  }

  return (
    <>
      <div className="pos" ref={ref}>
        <button
          type="button"
          className="ib"
          aria-label={`Notifications, ${unread} unread`}
          aria-expanded={open}
          onClick={() => { if (!open) load(); setOpen(); }}
        >
          <IconBell className="i" stroke={1.8} />
          {unread > 0 && <span className="dot" />}
        </button>

        {open && (
          <div className="card dd notif">
            <div className="hd">
              <h3>Notifications {unread > 0 && <span className="pill p-info" style={{ marginLeft: 6 }}>{unread} unread</span>}</h3>
              <div className="row" style={{ gap: 4 }}>
                <button type="button" className="btn ghost sm" disabled={unread === 0} onClick={markAllRead}>
                  <IconChecks className="i" stroke={1.8} /> Mark all as read
                </button>
                <button type="button" className="btn ghost sm" disabled={items.length === 0} onClick={clearAll} aria-label="Clear all notifications" title="Clear all">
                  <IconTrash className="i" stroke={1.8} />
                </button>
              </div>
            </div>
            <div className="bd">
              {items.length === 0 && <div className="it empty">You’re all caught up. No notifications.</div>}
              {items.map((n) => (
                <Link
                  key={n.id}
                  href={n.tenderId ? `/tenders/${n.tenderId}` : '#'}
                  onClick={() => markRead(n)}
                  className={`it ${n.readAt ? '' : 'unread'}`}
                >
                  <p>{n.message}</p>
                  <span>{fmtDateTime(n.createdAt)}</span>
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
