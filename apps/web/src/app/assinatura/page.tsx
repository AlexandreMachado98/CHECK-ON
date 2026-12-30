import type { Metadata } from 'next';
import SignatureVerification from './verification';

export const metadata: Metadata = {
  title: 'Verificar assinatura | CHECK-ON',
  robots: { index: false, follow: false, noarchive: true },
};

/** Verificação digitando o código impresso no PDF. */
export default function VerifyFormPage() {
  return <SignatureVerification code={null} />;
}
