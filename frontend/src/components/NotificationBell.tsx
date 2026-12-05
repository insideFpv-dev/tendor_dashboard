'use client';

import { IconBell, IconBellOff } from '@tabler/icons-react';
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

/** Bell in the top bar: Tabler dropdown card + toast popup for live notifications. */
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
      <div className="nav-item position-relative">
        <button
          type="button"
          className="nav-link px-0 border-0 bg-transparent position-relative"
          onClick={() => setOpen(!open)}
          aria-expanded={open}
          aria-label={`Notifications, ${unread} unread`}
        >
          <IconBell size={22} stroke={1.75} />
          {unread > 0 && <span className="badge bg-primary text-primary-fg badge-notification badge-pill">{unread}</span>}
        </button>

        {open && (
          <div className="dropdown-menu dropdown-menu-arrow dropdown-menu-end dropdown-menu-card show notif-menu" data-bs-theme="light">
            <div className="card">
              <div className="card-header">
                <h3 className="card-title">Notifications</h3>
                {unread > 0 && <span className="badge bg-primary-lt ms-auto">{unread} unread</span>}
              </div>
              <div className="list-group list-group-flush list-group-hoverable notif-list">
                {items.length === 0 && (
                  <div className="list-group-item text-secondary d-flex align-items-center gap-2">
                    <IconBellOff size={18} /> No notifications yet
                  </div>
                )}
                {items.map((n) => (
                  <div key={n.id} className="list-group-item">
                    <div className="row align-items-center">
                      <div className="col-auto">
                        <span className={`status-dot d-block ${n.readAt ? 'bg-secondary' : 'status-dot-animated bg-primary'}`} />
                      </div>
                      <div className="col">
                        <Link
                          href={n.tenderId ? `/tenders/${n.tenderId}` : '#'}
                          onClick={() => markRead(n)}
                          className={`d-block text-body ${n.readAt ? '' : 'fw-bold'}`}
                        >
                          {n.message}
                        </Link>
                        <div className="text-secondary small mt-1">
                          {n.readAt ? '' : 'Unread · '}
                          {fmtDateTime(n.createdAt)}
                        </div>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}
      </div>

      {toast && (
        <div className="toast-container position-fixed bottom-0 end-0 p-3" style={{ zIndex: 1100 }} data-bs-theme="light">
          <div className="toast show" role="status" aria-live="polite">
            <div className="toast-header">
              <IconBell size={18} className="me-2 text-primary" />
              <strong className="me-auto">New notification</strong>
              <button type="button" className="btn-close" aria-label="Close" onClick={() => setToast(null)} />
            </div>
            <div className="toast-body">
              {toast.message}
              {toast.tenderId && (
                <div className="mt-2">
                  <Link href={`/tenders/${toast.tenderId}`} className="btn btn-primary btn-sm">Open tender</Link>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </>
  );
}
