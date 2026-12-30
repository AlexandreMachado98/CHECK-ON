/**
 * Siglas da escala: F (folga) e T (trabalho; T1, T2... pelo horário) são fixas; a empresa cria as próprias, de
 * ausência (férias, atestado...: o dia não tem trabalho) ou de trabalho (treinamento...: dia de trabalho com outra
 * sigla), cada uma com uma cor. As cores são fixas em hexadecimal porque a grade sai igual na tela e na impressão.
 */
export type LegendKind = 'AUSENCIA' | 'TRABALHO';
export type LegendColor = 'azul' | 'roxo' | 'rosa' | 'vermelho' | 'laranja' | 'amarelo' | 'verde' | 'cinza';

export interface LegendItem {
  code: string;
  label: string;
  /** Só nas siglas da empresa. */
  kind?: LegendKind | null;
  color?: LegendColor | null;
  /** Só em F, T e turnos (T1...): a sigla que a empresa escolheu para aparecer no lugar (ex.: FG para folga). */
  alias?: string | null;
}

/** Sigla que aparece para [code]: a escolhida na legenda (F, T e turnos) ou a própria. */
export function shownCode(legend: LegendItem[] | undefined, code: string): string {
  return legend?.find((i) => i.code === code)?.alias || code;
}

/** Ausência marcada num dia (sigla da empresa, observação e quem marcou). */
export interface DayMark { code: string; notes: string | null; by: string | null }

export const LEGEND_COLORS: Record<LegendColor, { name: string; bg: string; fg: string }> = {
  azul: { name: 'Azul', bg: '#93c5fd', fg: '#172554' },
  roxo: { name: 'Roxo', bg: '#c4b5fd', fg: '#2e1065' },
  rosa: { name: 'Rosa', bg: '#f9a8d4', fg: '#500724' },
  vermelho: { name: 'Vermelho', bg: '#fca5a5', fg: '#7f1d1d' },
  laranja: { name: 'Laranja', bg: '#fdba74', fg: '#431407' },
  amarelo: { name: 'Amarelo', bg: '#fde047', fg: '#422006' },
  verde: { name: 'Verde-água', bg: '#5eead4', fg: '#042f2e' },
  cinza: { name: 'Cinza', bg: '#e2e8f0', fg: '#1e293b' },
};
export const COLOR_KEYS = Object.keys(LEGEND_COLORS) as LegendColor[];

export const KIND_LABEL: Record<LegendKind, string> = { AUSENCIA: 'Ausência', TRABALHO: 'Trabalho' };

/** Sigla da empresa (não é F, T, turno T1/T2... nem as antigas D, N, DN). */
export const isCustomCode = (code: string) => !['F', 'T', 'D', 'N', 'DN'].includes(code) && !/^T\d+$/.test(code);

/** Cor de uma sigla da empresa na grade. */
export function customColor(item: LegendItem | undefined) {
  return LEGEND_COLORS[item?.color ?? 'cinza'] ?? LEGEND_COLORS.cinza;
}

/** Sugestões comuns para começar (o gestor escolhe as que usa). */
export const SUGGESTED_CODES: { code: string; label: string; kind: LegendKind; color: LegendColor }[] = [
  { code: 'FE', label: 'Férias', kind: 'AUSENCIA', color: 'azul' },
  { code: 'AT', label: 'Atestado médico', kind: 'AUSENCIA', color: 'vermelho' },
  { code: 'FA', label: 'Falta', kind: 'AUSENCIA', color: 'laranja' },
  { code: 'AF', label: 'Afastado (INSS)', kind: 'AUSENCIA', color: 'rosa' },
  { code: 'LI', label: 'Licença', kind: 'AUSENCIA', color: 'amarelo' },
  { code: 'TR', label: 'Treinamento', kind: 'TRABALHO', color: 'roxo' },
  { code: 'IN', label: 'Integração', kind: 'TRABALHO', color: 'verde' },
];
