import type { Metadata, Viewport } from 'next';
import SurveyForm from './survey-form';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Questionário de materialidade | CHECK-ON',
  description: 'Sistema integrado operacional',
  // Página filha não herda a imagem da raiz quando define openGraph: a imagem vai explícita.
  openGraph: { title: 'Questionário de materialidade', description: 'Sistema integrado operacional', images: [{ url: '/opengraph-image.png', width: 1200, height: 630, alt: 'CHECK-ON — sistema integrado operacional' }], siteName: 'CHECK-ON', locale: 'pt_BR', type: 'website' },
  robots: { index: false, follow: false, noarchive: true },
};

export const viewport: Viewport = { width: 'device-width', initialScale: 1, themeColor: '#047857' };

// Questionário de materialidade ESG aberto pelo link, QR Code ou WhatsApp (sem login).
export default async function PublicSurveyPage({ params, searchParams }: { params: Promise<{ token: string }>; searchParams: Promise<{ publico?: string | string[] }> }) {
  const { token } = await params;
  const { publico } = await searchParams;
  // ?publico=<id>: link específico de um público (abre direto nas perguntas dele).
  const group = typeof publico === 'string' && /^[0-9a-f-]{36}$/i.test(publico) ? publico : undefined;
  return <SurveyForm token={token} initialGroup={group} />;
}
