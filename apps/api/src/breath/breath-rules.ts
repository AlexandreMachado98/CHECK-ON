/** Regras puras do bafômetro (iguais às do app, em BreathRules.kt). */

export const BREATH_REASONS = { RECUSA: 'Recusa do motorista', APARELHO: 'Aparelho com defeito ou indisponível', OUTRO: 'Outro motivo' } as const;
export type BreathReason = keyof typeof BREATH_REASONS;
export type BreathStatus = 'APROVADO' | 'ACIMA' | 'NAO_REALIZADO';
export type BreathDecision = 'LIBERADO' | 'AFASTADO';

/** Intervalo mínimo para repetir o teste depois de um resultado acima do limite. */
export const RETEST_MINUTES = 15;
/** Maior resultado aceito (mg/L): acima disso é número digitado errado. */
export const MAX_RESULT = 5;
const HOUR = 3_600_000;

export const breathStatus = (resultMgL: number, limitMgL: number): BreathStatus => (resultMgL > limitMgL ? 'ACIMA' : 'APROVADO');

export interface BreathMoment {
  status: string;
  testedAt: Date;
  decision?: string | null;
  decidedAt?: Date | null;
}

/**
 * Situação do motorista num instante: OK, BLOQUEADO (acima do limite ou afastado) ou PENDENTE (sem teste válido).
 * Vale o último teste dentro da validade. A decisão do gestor prevalece sobre os testes anteriores a ela, e um
 * teste novo não desfaz o afastamento (só outra decisão, ou o fim da validade).
 */
export function breathState(tests: BreathMoment[], at: Date, validHours: number): 'OK' | 'BLOQUEADO' | 'PENDENTE' {
  const valid = tests
    .filter((t) => t.testedAt <= at && at.getTime() - t.testedAt.getTime() <= validHours * HOUR)
    .sort((a, b) => a.testedAt.getTime() - b.testedAt.getTime());
  const last = valid.at(-1);
  if (!last) return 'PENDENTE';
  const decided = valid.filter((t) => t.decision && t.decidedAt && t.decidedAt <= at).sort((a, b) => a.decidedAt!.getTime() - b.decidedAt!.getTime()).at(-1);
  if (decided?.decision === 'AFASTADO') return 'BLOQUEADO';
  if (last.status === 'APROVADO') return 'OK';
  // A decisão no próprio teste vale mesmo com o relógio do celular adiantado em relação ao do servidor.
  if (decided && (decided === last || decided.decidedAt! >= last.testedAt)) return 'OK';
  return last.status === 'ACIMA' ? 'BLOQUEADO' : 'PENDENTE';
}
