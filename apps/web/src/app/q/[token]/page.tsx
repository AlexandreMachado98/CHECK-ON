import type { Metadata, Viewport } from 'next';
import SurveyForm from './survey-form';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Questionário de materialidade | CHECK-ON',
  robots: { index: false, follow: false, noarchive: true },
};

export const viewport: Viewport = { width: 'device-width', initialScale: 1, themeColor: '#047857' };

// Questionário de materialidade ESG aberto pelo link, QR Code ou WhatsApp (sem login).
export default async function PublicSurveyPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  return <SurveyForm token={token} />;
}
