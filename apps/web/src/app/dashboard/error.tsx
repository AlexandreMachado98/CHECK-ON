'use client';

import { useEffect } from 'react';
import { ErrorFallback } from '@/components/error-fallback';
import { reportError } from '@/lib/report-error';

// Erros dentro do painel ficam aqui: o menu lateral continua na tela. O erro vai para "Erros do sistema".
export default function DashboardError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    reportError(error);
  }, [error]);
  return <ErrorFallback error={error} reset={reset} />;
}
