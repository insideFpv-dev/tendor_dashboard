'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { io } from 'socket.io-client';
import { api, API_URL, getToken } from '@/lib/api';

interface Notification {
  id: string;
  tenderId: string | null;
  message: string;
  readAt: string | null;
  createdAt: string;
}

/** Bell with unread count + live popup (toast) when a new notification arrives. */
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
    await api(`/notifications/${n.id}/read`, { method: 'PATCH' });
    setItems((prev) => prev.map((x) => (x.id === n.id ? { ...x, readAt: new Date().toISOString() } : x)));
  }

  return (
    <div className="relative">
      <button className="btn-secondary" onClick={() => setOpen(!open)}>
        Notifications {unread > 0 && <span className="ml-1 rounded-full bg-brand px-2 text-white">{unread}</span>}
      </button>

      {open && (
        <div className="absolute right-0 z-10 mt-2 w-96 rounded-xl border bg-white text-ink shadow-lg">
          {items.length === 0 && <p className="p-4 text-gray-600">No notifications</p>}
          {items.map((n) => (
            <Link
              key={n.id}
              href={n.tenderId ? `/tenders/${n.tenderId}` : '#'}
              onClick={() => markRead(n)}
              className={`block border-b p-4 ${n.readAt ? 'text-gray-600' : 'font-semibold'}`}
            >
              {n.message}
              <span className="block text-xs text-gray-500">{new Date(n.createdAt).toLocaleString('en-IN')}</span>
            </Link>
          ))}
        </div>
      )}

      {toast && (
        <div className="fixed bottom-6 right-6 z-20 max-w-sm rounded-xl border-l-8 border-brand bg-white text-ink p-4 shadow-xl">
          <p className="font-semibold">{toast.message}</p>
          {toast.tenderId && <Link href={`/tenders/${toast.tenderId}`} className="text-sm underline">Open tender</Link>}
        </div>
      )}
    </div>
  );
}
