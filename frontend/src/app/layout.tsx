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
    <html lang="en" suppressHydrationWarning>
      <head>
        {/* Collapsed sidebar from the first paint, so it doesn't open and close on every page load */}
        <script dangerouslySetInnerHTML={{ __html: "try{if(localStorage.getItem('sidebar-tender')==='hidden'&&!matchMedia('(max-width: 860px)').matches)document.documentElement.classList.add('sb-collapsed')}catch(e){}" }} />
      </head>
      <body data-app="tender">
        <AuthProvider>
          <AppShell>{children}</AppShell>
        </AuthProvider>
      </body>
    </html>
  );
}
