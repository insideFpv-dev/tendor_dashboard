import '@tabler/core/dist/css/tabler.min.css';
import '@tabler/core/dist/css/tabler-themes.min.css';
import './globals.css';
import { AppShell } from '@/components/AppShell';
import { AuthProvider } from '@/lib/auth';

export const metadata = { title: 'Tender Dashboard · Inside FPV' };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    // neutral = Tabler's near-black gray palette, so the dark sidebar reads as black
    <html lang="en" data-bs-theme="light" data-bs-theme-base="neutral">
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        <link href="https://fonts.googleapis.com/css2?family=Inter:wght@300;400;500;600;700&display=swap" rel="stylesheet" />
      </head>
      <body>
        <AuthProvider>
          <AppShell>{children}</AppShell>
        </AuthProvider>
      </body>
    </html>
  );
}
