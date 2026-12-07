import './harbor.css';
import './globals.css';
import { AppShell } from '@/components/AppShell';
import { AuthProvider } from '@/lib/auth';
import { Roboto_Mono, Sora } from 'next/font/google';

// Self-hosted (audit A8): Next downloads these once at build time and serves them from this
// app, so pages make no requests to Google.
const sora = Sora({ subsets: ['latin'], weight: ['400', '500', '600', '700'], variable: '--font-sora', display: 'swap' });
const robotoMono = Roboto_Mono({ subsets: ['latin'], weight: ['400', '500', '600', '700'], variable: '--font-roboto-mono', display: 'swap' });

export const metadata = { title: 'Tender Dashboard · Inside FPV' };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${sora.variable} ${robotoMono.variable}`}>
      <body data-app="tender">
        <AuthProvider>
          <AppShell>{children}</AppShell>
        </AuthProvider>
      </body>
    </html>
  );
}
