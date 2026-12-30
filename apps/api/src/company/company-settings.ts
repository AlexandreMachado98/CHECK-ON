import { ClsServiceManager } from 'nestjs-cls';

type TenantReader = {
  tenant: { findUnique(args: { where: { id: string }; select: { autoBlockCriticalNc: true } }): Promise<{ autoBlockCriticalNc: boolean } | null> };
};

/**
 * Configuração da empresa "NC crítica bloqueia o veículo". Na falta da empresa no contexto,
 * mantém o comportamento seguro (bloquear).
 */
export async function autoBlockCriticalNc(client: TenantReader, tenantId?: string | null): Promise<boolean> {
  const id = tenantId ?? ClsServiceManager.getClsService()?.get<string>('tenantId');
  if (!id) return true;
  const tenant = await client.tenant.findUnique({ where: { id }, select: { autoBlockCriticalNc: true } });
  return tenant?.autoBlockCriticalNc ?? true;
}

/** Mês "2026-12" de um dia "2026-12-15". */
const monthOf = (day: string) => day.slice(0, 7);

type ScheduleReader = {
  tenant: { findUnique(args: { where: { id: string }; select: { scheduleEnabled: true } }): Promise<{ scheduleEnabled: boolean } | null> };
  schedulePublication: { findFirst(args: { where: { tenantId: string; month: string | { gte: string } }; select: { id: true } }): Promise<{ id: string } | null> };
};

/**
 * O colaborador pode ver a escala no app neste dia? Só com a função Escala ligada na empresa E com o mês lançado
 * pelo gestor ("Lançar no app"). Sem isso, o app não mostra nada de escala (turno do dia, folga, "fui chamado").
 */
export async function scheduleVisibleInApp(client: ScheduleReader, tenantId: string | null | undefined, day: string): Promise<boolean> {
  if (!tenantId) return false;
  const tenant = await client.tenant.findUnique({ where: { id: tenantId }, select: { scheduleEnabled: true } });
  if (!tenant?.scheduleEnabled) return false;
  return !!(await client.schedulePublication.findFirst({ where: { tenantId, month: monthOf(day) }, select: { id: true } }));
}

/**
 * A aba Escala aparece no app? Com a função ligada e o mês de hoje OU um mês seguinte lançado: o gestor costuma lançar
 * o mês que vem antes de ele começar, e o colaborador já precisa ver (o mês de hoje sem lançar continua sem turno e sem
 * folga; a semana mostra só os dias dos meses lançados).
 */
export async function scheduleTabVisibleInApp(client: ScheduleReader, tenantId: string | null | undefined, day: string): Promise<boolean> {
  if (!tenantId) return false;
  const tenant = await client.tenant.findUnique({ where: { id: tenantId }, select: { scheduleEnabled: true } });
  if (!tenant?.scheduleEnabled) return false;
  return !!(await client.schedulePublication.findFirst({ where: { tenantId, month: { gte: monthOf(day) } }, select: { id: true } }));
}
