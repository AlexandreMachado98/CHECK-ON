import type { Metadata, Viewport } from 'next';
import CensusForm from './census-form';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Censo de Diversidade e Inclusão | CHECK-ON',
  robots: { index: false, follow: false, noarchive: true },
  // Link do censo não vai para outros sites (anonimato).
  referrer: 'no-referrer',
};

export const viewport: Viewport = { width: 'device-width', initialScale: 1, themeColor: '#047857' };

// Censo anônimo aberto pelo link, QR Code ou WhatsApp (sem login).
export default async function PublicCensusPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  return <CensusForm token={token} />;
}
