'use client';

import { AlertTriangle, X } from 'lucide-react';
import { Button } from '@/components/ui/button';

/**
 * Estados de tela no mesmo padrão em todo o portal: erro ao carregar (com "Tentar de novo") e lista vazia.
 */

/** Faixa de erro no topo da tela (os dados que já estavam na tela continuam). */
export function ErrorBanner({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div role="alert" className="mb-4 flex flex-col gap-2 rounded-lg border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800 sm:flex-row sm:items-center sm:justify-between">
      <p className="flex items-start gap-2"><AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />{message}</p>
      {onRetry && <Button size="sm" variant="outline" className="shrink-0 bg-white" onClick={onRetry}>Tentar de novo</Button>}
    </div>
  );
}

/** Erro no lugar da lista (nada carregou). */
export function ErrorState({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div role="alert" className="flex flex-col items-center px-6 py-12 text-center text-sm">
      <AlertTriangle className="mb-3 h-8 w-8 text-rose-600" aria-hidden="true" />
      <p className="mb-4 max-w-md text-rose-800">{message}</p>
      {onRetry && <Button variant="outline" size="sm" onClick={onRetry}>Tentar de novo</Button>}
    </div>
  );
}

/** Lista vazia ou sem resultado para a busca. */
export function EmptyText({ children }: { children: React.ReactNode }) {
  return <p className="px-6 py-10 text-center text-sm text-slate-500">{children}</p>;
}

/** "Limpar filtros": sempre ao lado da busca, só aparece quando algum filtro está ativo. */
export function ClearFilters({ active, onClear }: { active: boolean; onClear: () => void }) {
  if (!active) return null;
  return (
    <Button type="button" variant="ghost" size="sm" className="h-9 text-slate-600" onClick={onClear}>
      <X className="mr-1 h-4 w-4" aria-hidden="true" />Limpar filtros
    </Button>
  );
}
