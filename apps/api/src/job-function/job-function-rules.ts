/** Regras das funções (cargos) cadastradas pelo gestor. Funções puras. */

export const MAX_FUNCTION_NAME = 60;

/** As quatro funções fixas do sistema (valor guardado no colaborador e nome na tela). */
export const BUILT_IN_FUNCTIONS = [
  { value: 'MOTORISTA', label: 'Motorista' },
  { value: 'TECNICO', label: 'Técnico de Manutenção' },
  { value: 'OPERADOR', label: 'Operador de Frota' },
  { value: 'SUPERVISOR', label: 'Supervisor Operacional' },
] as const;

/** Nome como é gravado: sem espaços sobrando e no tamanho permitido. */
export function cleanFunctionName(value: string | null | undefined): string {
  return (value ?? '').replace(/\s+/g, ' ').trim().slice(0, MAX_FUNCTION_NAME);
}

/** Nome para comparar: sem acento nem caixa ("Auxiliar  de Pátio" e "auxiliar de patio" são a mesma função). */
export function plainFunctionName(value: string | null | undefined): string {
  return cleanFunctionName(value)
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase();
}

/** O nome já é de uma função fixa (pelo valor ou pelo nome da tela) ou de outra cadastrada? */
export function functionNameTaken(name: string, others: { id: string; name: string }[], exceptId?: string): boolean {
  const wanted = plainFunctionName(name);
  const builtIn = BUILT_IN_FUNCTIONS.some((f) => plainFunctionName(f.label) === wanted || plainFunctionName(f.value) === wanted);
  return builtIn || others.some((other) => other.id !== exceptId && plainFunctionName(other.name) === wanted);
}
