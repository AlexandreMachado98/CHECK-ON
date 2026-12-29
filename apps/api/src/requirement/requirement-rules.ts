import { addDaysIso, isoDay, todayIso } from '../electromechanical/em-rules';

export { addDaysIso, isoDay, todayIso };

export const REQUIREMENT_KINDS = ['LEGAL', 'CONTRATUAL'] as const;
export type RequirementKind = (typeof REQUIREMENT_KINDS)[number];

/** A quem o requisito se refere (só para organizar a matriz). */
export const REQUIREMENT_SCOPES = ['EMPRESA', 'VEICULO', 'MOTORISTA'] as const;

/** Indicadores do próprio sistema que podem acompanhar um requisito como evidência viva. */
export const REQUIREMENT_INDICATORS = ['ELETROMECANICA', 'CHECKLIST', 'MANUTENCAO', 'TREINAMENTOS'] as const;
export type RequirementIndicator = (typeof REQUIREMENT_INDICATORS)[number];

export const CHECK_RESULTS = ['ATENDE', 'PARCIAL', 'NAO_ATENDE'] as const;
export type CheckResult = (typeof CHECK_RESULTS)[number];

/** Periodicidade aceita: de semanal a cada 3 anos. */
export const MIN_FREQUENCY_DAYS = 7;
export const MAX_FREQUENCY_DAYS = 1095;
/** Aviso de verificação próxima: 15 dias antes, ou metade da periodicidade quando ela é curta. */
export const REQUIREMENT_WARN_DAYS = 15;

export function warnDaysFor(frequencyDays: number): number {
  return Math.min(REQUIREMENT_WARN_DAYS, Math.floor(frequencyDays / 2));
}

/** Prazo da verificação: atrasada, vence em breve ou em dia. */
export type ScheduleState = 'ATRASADA' | 'VENCE_EM_BREVE' | 'EM_DIA';

const DAY = 24 * 60 * 60 * 1000;
const daysBetween = (from: string, to: string) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY);

export type Schedule = { state: ScheduleState; nextCheckAt: string; daysLeft: number };

/** A verificação vale até o fim do dia marcado: atrasa no dia seguinte. */
export function scheduleStatus(nextCheckAt: Date | string, frequencyDays: number, today = todayIso()): Schedule {
  const next = typeof nextCheckAt === 'string' ? nextCheckAt.slice(0, 10) : isoDay(nextCheckAt)!;
  const daysLeft = daysBetween(today, next);
  const state: ScheduleState = daysLeft < 0 ? 'ATRASADA' : daysLeft <= warnDaysFor(frequencyDays) ? 'VENCE_EM_BREVE' : 'EM_DIA';
  return { state, nextCheckAt: next, daysLeft };
}

/** Próxima verificação depois de uma feita em `checkedAt`. */
export function nextCheckAfter(checkedAt: string, frequencyDays: number): string {
  return addDaysIso(checkedAt.slice(0, 10), frequencyDays);
}

/** Ação corretiva aberta: atrasada quando passou do prazo. */
export function actionOverdue(dueAt: Date | string | null | undefined, today = todayIso()): boolean {
  const due = typeof dueAt === 'string' ? dueAt.slice(0, 10) : isoDay(dueAt ?? null);
  return !!due && due < today;
}

/**
 * Requisitos sugeridos para a empresa começar a matriz de frota. As fontes são as referências mais
 * comuns; a empresa confere com o jurídico ou o SESMT e ajusta (artigos, cláusulas, periodicidade).
 */
export const SUGGESTED_REQUIREMENTS: ReadonlyArray<{
  kind: RequirementKind;
  title: string;
  source: string;
  scope: (typeof REQUIREMENT_SCOPES)[number];
  frequencyDays: number;
  evidence: string;
  indicator?: RequirementIndicator;
  description?: string;
}> = [
  {
    kind: 'LEGAL',
    title: 'Motoristas com CNH válida e na categoria do veículo',
    source: 'Código de Trânsito Brasileiro (Lei 9.503/1997), arts. 143 e 159',
    scope: 'MOTORISTA',
    frequencyDays: 90,
    evidence: 'Cópia da CNH de cada motorista, com validade e categoria conferidas.',
  },
  {
    kind: 'LEGAL',
    title: 'Exame toxicológico dos motoristas das categorias C, D e E',
    source: 'Código de Trânsito Brasileiro, art. 148-A',
    scope: 'MOTORISTA',
    frequencyDays: 180,
    evidence: 'Resultado do exame de cada motorista dentro do prazo.',
  },
  {
    kind: 'LEGAL',
    title: 'Jornada, pausas e descanso do motorista profissional',
    source: 'Lei 13.103/2015 (Lei do Motorista) e CLT, arts. 235-A a 235-G',
    scope: 'MOTORISTA',
    frequencyDays: 30,
    evidence: 'Controle de jornada (ponto, diário de bordo ou telemetria) sem excessos.',
  },
  {
    kind: 'LEGAL',
    title: 'Veículos licenciados (CRLV do ano em vigor)',
    source: 'Código de Trânsito Brasileiro, arts. 130 e 133',
    scope: 'VEICULO',
    frequencyDays: 365,
    evidence: 'CRLV de cada veículo do exercício atual.',
  },
  {
    kind: 'LEGAL',
    title: 'Equipamentos obrigatórios e cronotacógrafo, quando exigido',
    source: 'Código de Trânsito Brasileiro, art. 105, e resoluções do CONTRAN em vigor',
    scope: 'VEICULO',
    frequencyDays: 90,
    evidence: 'Checklist com os itens obrigatórios e certificado de verificação do cronotacógrafo.',
    indicator: 'CHECKLIST',
  },
  {
    kind: 'LEGAL',
    title: 'Exames ocupacionais (ASO) dos motoristas em dia',
    source: 'NR-07 (PCMSO)',
    scope: 'MOTORISTA',
    frequencyDays: 90,
    evidence: 'ASO de cada motorista dentro da validade definida no PCMSO.',
  },
  {
    kind: 'LEGAL',
    title: 'Riscos da atividade de transporte no inventário do PGR',
    source: 'NR-01 (Gerenciamento de Riscos Ocupacionais)',
    scope: 'EMPRESA',
    frequencyDays: 365,
    evidence: 'Inventário de riscos e plano de ação do PGR revisados.',
  },
  {
    kind: 'CONTRATUAL',
    title: 'Inspeção eletromecânica dos veículos dentro da validade',
    source: 'Contrato com o cliente (informe o número e a cláusula)',
    scope: 'VEICULO',
    frequencyDays: 30,
    evidence: 'Laudo de cada veículo registrado no CHECK-ON.',
    indicator: 'ELETROMECANICA',
  },
  {
    kind: 'CONTRATUAL',
    title: 'Checklist pré-uso diário de cada veículo',
    source: 'Contrato com o cliente (informe o número e a cláusula)',
    scope: 'VEICULO',
    frequencyDays: 30,
    evidence: 'Inspeções do aplicativo, com assinatura do motorista.',
    indicator: 'CHECKLIST',
  },
  {
    kind: 'CONTRATUAL',
    title: 'Manutenção preventiva conforme o plano',
    source: 'Contrato com o cliente (informe o número e a cláusula)',
    scope: 'VEICULO',
    frequencyDays: 30,
    evidence: 'Manutenções registradas no CHECK-ON dentro do km ou do prazo do plano.',
    indicator: 'MANUTENCAO',
  },
  {
    kind: 'CONTRATUAL',
    title: 'Integração e treinamentos obrigatórios dos motoristas em dia',
    source: 'Contrato com o cliente (informe o número e a cláusula)',
    scope: 'MOTORISTA',
    frequencyDays: 30,
    evidence: 'Integração da empresa e do cliente e treinamentos (ex.: direção defensiva) dentro da validade.',
    indicator: 'TREINAMENTOS',
  },
];
