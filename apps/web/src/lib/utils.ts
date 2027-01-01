export { cn } from "cn"

/** Quantidade no formato brasileiro, com ponto de milhar ("22.500"). */
/** "1 resposta" / "2 respostas": contagem com a palavra no singular ou no plural. */
export function nOf(count: number, singular: string, plural: string): string {
  return `${count} ${count === 1 ? singular : plural}`;
}

export function formatCount(n: number): string {
  return n.toLocaleString('pt-BR');
}

/** Km no formato brasileiro ("123.456 km"); vazio sem leitura. */
export function formatKm(km?: number | null): string {
  return km == null ? '' : `${km.toLocaleString('pt-BR')} km`;
}
