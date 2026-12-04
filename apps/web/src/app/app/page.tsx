import type { Metadata, Viewport } from 'next';
import InstallPage from './install';

export const metadata: Metadata = {
  title: 'Baixar o aplicativo | CHECK-ON',
  robots: { index: false, follow: false, noarchive: true },
};

export const viewport: Viewport = { width: 'device-width', initialScale: 1, themeColor: '#047857' };

// Link fixo para instalar o app (sem login): /app sempre leva à versão mais nova do APK.
export default function AppInstallPage() {
  return <InstallPage />;
}
