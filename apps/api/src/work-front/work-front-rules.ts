/** Regras da frente de trabalho (cadastro do gestor, dentro de um contrato). Funções puras. */

export const MAX_FRONT_NAME = 80;

/** Nome como é gravado: sem espaços sobrando e no tamanho permitido. */
export function cleanFrontName(value: string | null | undefined): string {
  return (value ?? '').replace(/\s+/g, ' ').trim().slice(0, MAX_FRONT_NAME);
}

/** Nome para comparar: sem acento, caixa nem espaços repetidos ("Pátio  Sul" e "patio sul" são a mesma frente). */
export function plainFrontName(value: string | null | undefined): string {
  return cleanFrontName(value)
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase();
}

/** Já existe uma frente com este nome (ignorando acento e caixa) entre as [others]? */
export function nameTaken(name: string, others: { id: string; name: string }[], exceptId?: string): boolean {
  const wanted = plainFrontName(name);
  return others.some((other) => other.id !== exceptId && plainFrontName(other.name) === wanted);
}
