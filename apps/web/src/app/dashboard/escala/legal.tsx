'use client';

import { useCallback, useRef, useState } from 'react';
import { isAxiosError } from 'axios';
import { AlertTriangle, Gavel, Scale } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';

export interface LegalIssue { code: string; severity: 'ERRO' | 'ALERTA'; day: string | null; message: string }
export interface LegalRule { code: string; title: string; law: string; rule: string; penalty: string }
interface RiskBody { code: 'LEGAL_RISK'; message: string; issues: LegalIssue[]; rules: LegalRule[] }

/** A resposta 409 da API quando a escala descumpre a lei. */
export function legalRiskOf(err: unknown): RiskBody | null {
  if (!isAxiosError(err) || err.response?.status !== 409) return null;
  const body = err.response.data as Partial<RiskBody> | undefined;
  return body?.code === 'LEGAL_RISK' && Array.isArray(body.issues) ? (body as RiskBody) : null;
}

/** Lista de problemas com a lei de cada um (tela, janela de risco e impressão). */
export function IssueList({ issues, rules }: { issues: LegalIssue[]; rules: LegalRule[] }) {
  const byCode = new Map(rules.map((r) => [r.code, r]));
  const codes = [...new Set(issues.map((i) => i.code))];
  return (
    <div className="space-y-3">
      {codes.map((code) => {
        const rule = byCode.get(code);
        const list = issues.filter((i) => i.code === code);
        const error = list.some((i) => i.severity === 'ERRO');
        return (
          <div key={code} className={`rounded-xl border p-3 ${error ? 'border-rose-200 bg-rose-50/60' : 'border-amber-200 bg-amber-50/60'}`}>
            <p className={`flex items-center gap-1.5 text-sm font-semibold ${error ? 'text-rose-800' : 'text-amber-900'}`}>
              <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />{rule?.title ?? code}
              <span className={`ml-auto rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${error ? 'bg-rose-600 text-white' : 'bg-amber-500 text-white'}`}>{error ? 'Fora da lei' : 'Atenção'}</span>
            </p>
            <ul className="mt-1.5 list-disc space-y-0.5 pl-5 text-sm text-slate-800">{list.map((i) => <li key={i.message}>{i.message}</li>)}</ul>
            {rule && (
              <dl className="mt-2 space-y-1 text-xs text-slate-700">
                <div className="flex gap-1.5"><Scale className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-500" aria-hidden="true" /><div><dt className="inline font-semibold">Lei: </dt><dd className="inline">{rule.law}. {rule.rule}</dd></div></div>
                <div className="flex gap-1.5"><Gavel className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-500" aria-hidden="true" /><div><dt className="inline font-semibold">Riscos e penalidades: </dt><dd className="inline">{rule.penalty}</dd></div></div>
              </dl>
            )}
          </div>
        );
      })}
    </div>
  );
}

/**
 * Pergunta ao usuário se assume o risco de uma escala fora da lei: mostra cada problema, a lei e as penalidades e
 * pede a justificativa. [ask] devolve a justificativa (assumiu) ou null (desistiu).
 */
export function useLegalRisk() {
  const [risk, setRisk] = useState<(RiskBody & { who: string }) | null>(null);
  const [note, setNote] = useState('');
  const [agree, setAgree] = useState(false);
  const resolver = useRef<((value: string | null) => void) | null>(null);

  const ask = useCallback((body: RiskBody, who: string) => {
    setRisk({ ...body, who });
    setNote('');
    setAgree(false);
    return new Promise<string | null>((resolve) => { resolver.current = resolve; });
  }, []);

  function close(value: string | null) {
    resolver.current?.(value);
    resolver.current = null;
    setRisk(null);
  }

  const dialog = risk && (
    <Dialog open onOpenChange={(o) => !o && close(null)}>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-rose-800"><AlertTriangle className="h-5 w-5" aria-hidden="true" />Escala fora da lei: {risk.who}</DialogTitle>
          <DialogDescription>
            O ideal é ajustar a escala. Se for mesmo necessário gravar assim, a empresa assume os riscos abaixo. A justificativa fica registrada com o seu nome e sai na impressão.
          </DialogDescription>
        </DialogHeader>
        <IssueList issues={risk.issues} rules={risk.rules} />
        <div className="space-y-1.5">
          <label htmlFor="risk-note" className="text-sm font-medium text-slate-800">Justificativa (obrigatória)</label>
          <textarea
            id="risk-note"
            rows={3}
            maxLength={500}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="Ex.: cobertura de férias; folga compensatória no dia 09; acordo coletivo nº ..."
            className="w-full rounded-md border border-input bg-white px-3 py-2 text-sm shadow-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          />
        </div>
        <label className="flex items-start gap-2 text-sm text-slate-800">
          <input type="checkbox" className="mt-0.5" checked={agree} onChange={(e) => setAgree(e.target.checked)} />
          <span>Li os riscos e as penalidades e assumo a responsabilidade por gravar esta escala.</span>
        </label>
        <p className="text-xs text-slate-500">Resumo informativo da legislação. Confirme com o jurídico da empresa, principalmente as regras do seu acordo ou convenção coletiva.</p>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => close(null)}>Voltar e ajustar</Button>
          <Button type="button" className="bg-rose-700 hover:bg-rose-800" disabled={!agree || note.trim().length < 10} onClick={() => close(note.trim())}>
            Assumir o risco e gravar
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );

  return { ask, dialog };
}
