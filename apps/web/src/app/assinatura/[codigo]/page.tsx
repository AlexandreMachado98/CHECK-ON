import type { Metadata } from 'next';
import SignatureVerification from '../verification';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Verificação de assinatura | CHECK-ON',
  robots: { index: false, follow: false, noarchive: true },
};

// Next 15+: os parâmetros da rota chegam como Promise.
export default async function VerifyCodePage({ params }: { params: Promise<{ codigo: string }> }) {
  const { codigo } = await params;
  return <SignatureVerification code={codigo} />;
}
