import { Badge } from '@/components/ui/badge';
import { DECISION_LABEL, STATUS_LABEL, needsDecision, type BreathTest } from '@/lib/breath';

const TONE = {
  APROVADO: 'border-emerald-200 bg-emerald-50 text-emerald-700',
  ACIMA: 'border-rose-200 bg-rose-50 text-rose-700',
  NAO_REALIZADO: 'border-amber-200 bg-amber-50 text-amber-800',
};

/** Situação do teste e, se houver, a decisão do gestor. */
export function StatusBadge({ test }: { test: BreathTest }) {
  return (
    <span className="inline-flex flex-wrap gap-1">
      <Badge variant="secondary" className={TONE[test.status]}>{STATUS_LABEL[test.status]}</Badge>
      {test.decision && <Badge variant="secondary" className="border-slate-200 bg-slate-100 text-slate-700">{DECISION_LABEL[test.decision]}</Badge>}
      {needsDecision(test) && <Badge variant="secondary" className={TONE.NAO_REALIZADO}>Espera decisão</Badge>}
    </span>
  );
}
