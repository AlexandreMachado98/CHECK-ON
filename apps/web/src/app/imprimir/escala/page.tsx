'use client';

import { Suspense, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { Printer } from 'lucide-react';
import api from '@/lib/api';
import { apiErrorMessage } from '@/lib/types';
import { useStoredUser } from '@/lib/use-stored-user';
import { ScheduleSheet, type SheetData, type SheetRow } from '@/app/dashboard/escala/sheet';

interface Issue { code: string; severity: 'ERRO' | 'ALERTA'; day: string | null; message: string }
interface Rule { code: string; title: string; law: string; rule: string; penalty: string }
type MonthData = Omit<SheetData, 'rows'> & { rows: (Omit<SheetRow, 'issues'> & { issues: Issue[] })[]; rules: Rule[] };
interface Laws { rules: Rule[]; notes: { title: string; text: string }[] }

function PrintSchedule() {
  const params = useSearchParams();
  const month = params.get('month') ?? new Date().toISOString().slice(0, 7);
  const company = useStoredUser()?.tenantName;
  const [data, setData] = useState<MonthData | null>(null);
  const [laws, setLaws] = useState<Laws | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    Promise.all([api.get<MonthData>('/assignments/month', { params: { month } }), api.get<Laws>('/assignments/rules')])
      .then(([m, l]) => {
        setData(m.data);
        setLaws(l.data);
      })
      .catch((err) => setError(apiErrorMessage(err, 'Não foi possível carregar a escala para imprimir.')));
  }, [month]);

  // Só os motoristas com escala no mês (os demais não têm o que imprimir).
  const rows = useMemo(() => (data?.rows ?? []).filter((r) => Object.keys(r.days).length > 0), [data]);
  const usedRules = useMemo(() => {
    const codes = new Set(rows.flatMap((r) => r.issues.map((i) => i.code)));
    return (laws?.rules ?? []).filter((r) => codes.has(r.code));
  }, [rows, laws]);

  if (error) return <p className="p-8 text-sm text-rose-700">{error}</p>;
  if (!data || !laws) return <p className="p-8 text-sm text-slate-500">Preparando a impressão…</p>;

  return (
    <main className="print-sheet mx-auto max-w-[1400px] bg-white p-6 text-[11px] text-slate-900">
      <style>{`
        @page { size: A4 landscape; margin: 9mm; }
        @media print { .no-print { display: none !important; } body { background: white !important; } .print-sheet { padding: 0 !important; max-width: none !important; } }
        .avoid-break { break-inside: avoid; }
      `}</style>

      <div className="no-print mb-4 flex items-center justify-between rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm">
        <span>Modelo de impressão da escala. Use &ldquo;Salvar como PDF&rdquo; na janela de impressão para enviar por e-mail ou WhatsApp.</span>
        <button type="button" onClick={() => window.print()} className="inline-flex items-center gap-2 rounded-md bg-emerald-700 px-4 py-2 font-semibold text-white hover:bg-emerald-800">
          <Printer className="h-4 w-4" aria-hidden="true" />Imprimir
        </button>
      </div>

      {!rows.length ? (
        <p className="py-8 text-center text-sm text-slate-500">Nenhuma escala neste mês.</p>
      ) : (
        <ScheduleSheet data={data} company={company} compact />
      )}
      <p className="mt-1 text-right text-[8px] text-slate-500">Emitida em {new Date().toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })}</p>

      {rows.some((r) => r.issues.length) && (
        <section className="avoid-break mt-4">
          <h2 className="mb-1 text-sm font-bold">Conferência legal</h2>
          <ul className="space-y-1">
            {rows.filter((r) => r.issues.length).map((r) => {
              // Risco assumido: agrupado por justificativa (a mesma vale para vários dias).
              const risks = new Map<string, string[]>();
              for (const [d, c] of Object.entries(r.days)) if (c.risk) risks.set(c.risk, [...(risks.get(c.risk) ?? []), d.slice(8)]);
              return (
                <li key={r.driver.id} className="avoid-break">
                  <strong>{r.driver.name}</strong>
                  <ul className="ml-4 list-disc">
                    {r.issues.map((i) => (
                      <li key={i.message} className={i.severity === 'ERRO' ? 'text-rose-800' : ''}>{i.severity === 'ERRO' ? 'Fora da lei: ' : 'Atenção: '}{i.message}</li>
                    ))}
                    {[...risks].map(([note, ds]) => (
                      <li key={note} className="font-semibold text-rose-800">Risco assumido ({ds.length} {ds.length === 1 ? 'dia' : 'dias'}: {ds.join(', ')}) — {note}</li>
                    ))}
                  </ul>
                </li>
              );
            })}
          </ul>
        </section>
      )}

      <section className="avoid-break mt-4 grid grid-cols-2 gap-x-6 gap-y-2">
        <h2 className="col-span-2 text-sm font-bold">Base legal e observações</h2>
        {[...usedRules, ...laws.rules.filter((r) => ['INTERJORNADA', 'FOLGAS_SEMANAIS', 'JORNADA_EXCEDIDA', 'DSR_35H'].includes(r.code) && !usedRules.some((u) => u.code === r.code))].map((r) => (
          <div key={r.code}>
            <p className="font-semibold">{r.title}</p>
            <p>{r.rule} <span className="text-slate-600">({r.law})</span></p>
            <p className="text-slate-600"><strong>Penalidades:</strong> {r.penalty}</p>
          </div>
        ))}
        {laws.notes.map((n) => (
          <div key={n.title}>
            <p className="font-semibold">{n.title}</p>
            <p>{n.text}</p>
          </div>
        ))}
        <p className="col-span-2 text-[9px] text-slate-500">Resumo informativo da legislação vigente (Constituição com a EC 141/2026; CLT com a Lei 13.103/2015 e a decisão do STF na ADI 5322; Lei 605/1949; Código de Trânsito). Prevalecem o texto oficial e o acordo ou convenção coletiva da categoria.</p>
      </section>

      <footer className="avoid-break mt-10 grid grid-cols-2 gap-16 text-center text-[10px]">
        <div><div className="border-t border-slate-500 pt-1">Responsável pela escala</div></div>
        <div><div className="border-t border-slate-500 pt-1">Ciente dos motoristas</div></div>
      </footer>
    </main>
  );
}

/** Modelo de impressão da escala do mês (A4 deitado), com a conferência legal e a base legal. */
export default function PrintSchedulePage() {
  return (
    <Suspense fallback={<p className="p-8 text-sm text-slate-500">Preparando a impressão…</p>}>
      <PrintSchedule />
    </Suspense>
  );
}
