import Link from 'next/link';
import { NotificationBell } from '@/components/NotificationBell';
import { AuthProvider } from '@/lib/auth';
import './globals.css';

export const metadata = { title: 'Tender Management' };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        <AuthProvider>
          <header className="flex items-center justify-between bg-ink px-8 py-4 text-white">
            <Link href="/" className="text-xl font-bold">Tender <span className="text-brand">Management</span></Link>
            <NotificationBell />
          </header>
          <main className="mx-auto max-w-7xl p-8">{children}</main>
        </AuthProvider>
      </body>
    </html>
  );
}
