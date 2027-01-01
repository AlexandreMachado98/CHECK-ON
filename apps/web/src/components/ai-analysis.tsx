'use client';

import { useEffect, useState } from 'react';
import { BrainCircuit, LoaderCircle } from 'lucide-react';
import api from '@/lib/api';
import { apiErrorMessage } from '@/lib/types';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { confirmAction, notify } from '@/components/feedback';
import { nOf } from '@/lib/utils';

type Result = { summary: string; findings: { title: string; evidence: string }[]; created: number; model: string };

/**
 * Botão "Analisar com IA": manda só os resultados consolidados para o assistente e mostra a análise.
 * As sugestões criadas entram para aprovação (nunca viram plano sozinhas).
 */
export function AiAnalysisButton({ statusPath, run, disabled, onDone, what }: {
  statusPath: string;
  run: () => Promise<{ data: Result }>;
  disabled?: boolean;
  onDone?: () => void;
  what: string;
}) {
  const [enabled, setEnabled] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<Result | null>(null);

  useEffect(() => {
    let alive = true;
    api.get<{ enabled: boolean }>(statusPath).then((r) => { if (alive) setEnabled(r.data.enabled); }).catch(() => { if (alive) setEnabled(false); });
    return () => { alive = false; };
  }, [statusPath]);

  async function start() {
    if (!(await confirmAction({
      title: 'Analisar com IA?',
      message: `O assistente recebe só os resultados consolidados de ${what} (percentuais e notas, sem respostas individuais, comentários livres ou nomes) e devolve uma análise com sugestões. Os dados são processados pela Anthropic (Claude) fora do sistema. As sugestões entram para a sua aprovação. Pode levar 1 a 2 minutos.`,
      confirmLabel: 'Analisar',
    }))) return;
    setBusy(true);
    try {
      const { data } = await run();
      setResult(data);
      onDone?.();
    } catch (e) {
      notify(apiErrorMessage(e, 'Não foi possível fazer a análise.'));
    } finally {
      setBusy(false);
    }
  }

  // Sem a chave da IA no servidor o botão nem aparece: o sistema segue com as sugestões por regras.
  if (!enabled) return null;
  return (
    <>
      <Button size="sm" variant="outline" disabled={busy || disabled} onClick={() => void start()}>
        {busy ? <LoaderCircle className="mr-1 h-4 w-4 animate-spin" /> : <BrainCircuit className="mr-1 h-4 w-4" />}
        {busy ? 'Analisando…' : 'Analisar com IA'}
      </Button>
      {result && (
        <Dialog open onOpenChange={(o) => { if (!o) setResult(null); }}>
          <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-2xl">
            <DialogHeader>
              <DialogTitle>Análise por IA</DialogTitle>
              <DialogDescription>Gerada a partir dos dados consolidados. Confira os números citados antes de usar a análise ou aprovar as sugestões.</DialogDescription>
            </DialogHeader>
            {result.summary && <p className="whitespace-pre-line text-sm text-slate-800">{result.summary}</p>}
            {result.findings.length > 0 && (
              <ul className="space-y-2 text-sm">
                {result.findings.map((f, i) => (
                  <li key={i} className="rounded-md border p-2">
                    <p className="font-medium">{f.title}</p>
                    <p className="text-xs text-slate-600">{f.evidence}</p>
                  </li>
                ))}
              </ul>
            )}
            <p className="rounded-md border border-violet-200 bg-violet-50 p-2 text-sm text-violet-900">
              {result.created ? `${nOf(result.created, 'sugestão de plano de ação criada', 'sugestões de plano de ação criadas')}, marcadas "Análise por IA". Aprove ou descarte em Planos de ação.` : 'Nenhuma sugestão nova: as ideias da IA já estavam entre os planos e sugestões existentes.'}
            </p>
            <DialogFooter>
              <Button variant="outline" onClick={() => { void navigator.clipboard?.writeText([result.summary, ...result.findings.map((f) => `• ${f.title}: ${f.evidence}`)].join('\n')).then(() => notify('Análise copiada.', 'success')).catch(() => {}); }}>Copiar análise</Button>
              <Button onClick={() => setResult(null)}>Fechar</Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}
    </>
  );
}
