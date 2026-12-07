'use client';

import { CalendarDays } from 'lucide-react';
import { localIsoToday } from '@/lib/electromechanical';
import { MonthView } from './month-view';

/**
 * Escala do mês: o gestor organiza a grade como quiser (cada dia ou o mês de uma vez), dentro da legislação. O que
 * fica fora da lei só é gravado com o risco assumido e justificativa. O app mostra a escala do dia e já preenche a rota.
 */
export default function AssignmentsPage() {
  const today = localIsoToday();
  return (
    <div className="space-y-6">
      <div>
        <h1 className="flex items-center gap-2 text-2xl font-bold text-slate-900"><CalendarDays className="h-6 w-6 text-emerald-700" aria-hidden="true" />Escala</h1>
        <p className="text-sm text-slate-600">
          Monte o mês de cada motorista: clique num dia ou use &ldquo;Definir no mês&rdquo;. O sistema confere a lei (jornada, descanso de 11 h, folgas e horas da semana) antes de gravar, e o app já preenche a rota com a escala do dia.
        </p>
      </div>
      <MonthView initialMonth={today.slice(0, 7)} today={today} />
    </div>
  );
}
