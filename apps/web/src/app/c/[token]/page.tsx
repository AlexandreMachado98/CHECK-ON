import type { Metadata, Viewport } from 'next';
import CensusForm from './census-form';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Censo de Diversidade e Inclusão | CHECK-ON',
  description: 'Sistema integrado operacional',
  // Página filha não herda a imagem da raiz quando define openGraph: a imagem vai explícita.
  openGraph: { title: 'Censo de Diversidade e Inclusão', description: 'Sistema integrado operacional', images: [{ url: '/opengraph-image.png', width: 1200, height: 630, alt: 'CHECK-ON — sistema integrado operacional' }], siteName: 'CHECK-ON', locale: 'pt_BR', type: 'website' },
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
