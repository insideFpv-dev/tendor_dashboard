import './harbor.css';
import './globals.css';
import { AppShell } from '@/components/AppShell';
import { AuthProvider } from '@/lib/auth';


export const metadata = {
  title: 'Tender Dashboard · insideFPV',
  icons: { icon: '/brand/insidefpv-logomark.png', apple: '/brand/insidefpv-logomark.png' },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body data-app="tender">
        <AuthProvider>
          <AppShell>{children}</AppShell>
        </AuthProvider>
      </body>
    </html>
  );
}
