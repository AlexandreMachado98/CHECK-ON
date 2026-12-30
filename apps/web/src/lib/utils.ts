export { cn } from "cn"

/** Quantidade no formato brasileiro, com ponto de milhar ("22.500"). */
export function formatCount(n: number): string {
  return n.toLocaleString('pt-BR');
}

/** Km no formato brasileiro ("123.456 km"); vazio sem leitura. */
export function formatKm(km?: number | null): string {
  return km == null ? '' : `${km.toLocaleString('pt-BR')} km`;
}
