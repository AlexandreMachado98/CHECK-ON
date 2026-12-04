/** Categorias da CNH aceitas no cadastro do colaborador. */
export const CNH_CATEGORIES = ['A', 'B', 'AB', 'C', 'D', 'E', 'AC', 'AD', 'AE', 'ACC'] as const;

/** Número da CNH só com dígitos; vazio vira null. */
export function cnhNumberValue(value: string | null | undefined): string | null | undefined {
  if (value === undefined) return undefined;
  const digits = (value ?? '').replace(/\D/g, '');
  return digits || null;
}
