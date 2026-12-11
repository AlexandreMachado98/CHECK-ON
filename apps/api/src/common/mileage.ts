/**
 * Km do veículo: só sobe, e só com um salto plausível. Um km digitado errado (um zero a mais) não pode virar o km do
 * veículo, senão todo registro seguinte parece "km menor". Para baixar, o gestor corrige o km do veículo no portal.
 */
export const MAX_MILEAGE_JUMP = 5000;

/** Maior distância de um trecho de rota (igual ao aviso do app): acima disso, é km digitado errado. */
export const MAX_LEG_KM = 2000;

/** Filtro do UPDATE que sobe o km: só quando [km] é maior e o salto é plausível (ou o veículo ainda não tem km). */
export function raiseMileageWhere(vehicleId: string, km: number) {
  return { id: vehicleId, mileage: { lt: km }, OR: [{ mileage: 0 }, { mileage: { gte: km - MAX_MILEAGE_JUMP } }] };
}

/** O km informado é um salto plausível em relação ao km atual do veículo? */
export function plausibleMileage(current: number, km: number): boolean {
  return current <= 0 || km - current <= MAX_MILEAGE_JUMP;
}
