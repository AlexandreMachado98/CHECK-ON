import { Controller, Get, Injectable, Module, Query, UseGuards } from '@nestjs/common';
import { Type } from 'class-transformer';
import { IsInt, IsOptional, Max, Min } from 'class-validator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { OPERATION_ROLES } from '../role/role-definitions';
import { PrismaService } from '../prisma/prisma.service';
import { dashboardTimeZone } from '../dashboard/time-zone';
import { localDay } from '../route/route-rules';

export const EXPIRATION_KINDS = {
  CNH: 'CNH',
  CRLV: 'CRLV / licenciamento',
  SEGURO: 'Seguro',
  TACOGRAFO: 'Tacógrafo',
  ELETROMECANICA: 'Laudo eletromecânico',
  INTEGRACAO_EMPRESA: 'Integração da empresa',
  INTEGRACAO_CLIENTE: 'Integração do cliente',
  TREINAMENTO: 'Treinamento',
} as const;
export type ExpirationKind = keyof typeof EXPIRATION_KINDS;

export interface ExpirationItem {
  kind: ExpirationKind;
  label: string;
  subject: { type: 'EMPLOYEE' | 'VEHICLE'; id: string; name: string };
  expiresAt: string;
  daysLeft: number;
  state: 'VENCIDO' | 'VENCE_EM_BREVE';
  /** Treinamento: id do registro (para corrigir a validade). */
  refId?: string;
}

const DAY = 24 * 60 * 60 * 1000;

/** Dias entre hoje e o vencimento, contados em dias do calendário ("AAAA-MM-DD"). Negativo: já venceu. */
export function daysBetween(today: string, day: string): number {
  return Math.round((Date.parse(`${day}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / DAY);
}

/**
 * Item do painel se vence dentro de [withinDays] (ou já venceu). Datas só de dia (@db.Date) usam o dia gravado;
 * as com hora usam o dia no fuso da empresa.
 */
export function expirationItem(
  kind: ExpirationKind,
  subject: ExpirationItem['subject'],
  date: Date | null | undefined,
  today: string,
  withinDays: number,
  timeZone: string,
  dateOnly = true,
  label?: string,
): ExpirationItem | null {
  if (!date) return null;
  const day = dateOnly ? date.toISOString().slice(0, 10) : localDay(date, timeZone);
  const daysLeft = daysBetween(today, day);
  if (daysLeft > withinDays) return null;
  return { kind, label: label ?? EXPIRATION_KINDS[kind], subject, expiresAt: day, daysLeft, state: daysLeft < 0 ? 'VENCIDO' : 'VENCE_EM_BREVE' };
}

export class ExpirationQueryDto {
  /** Até quantos dias à frente (padrão 30). */
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(365)
  days?: number;
}

@Injectable()
export class ExpirationService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Tudo que venceu ou vence nos próximos [days] dias: CNH, integrações e treinamentos dos colaboradores ativos;
   * CRLV, seguro, tacógrafo e laudo eletromecânico dos veículos ativos. Só dos contratos de quem pede (filtro do Prisma).
   */
  async list(days = 30, now = new Date()) {
    const timeZone = dashboardTimeZone();
    const today = localDay(now, timeZone);
    const limit = new Date(now.getTime() + (days + 1) * DAY);
    const due = { lte: limit };
    const [employees, vehicles] = await Promise.all([
      this.prisma.employee.findMany({
        where: {
          isActive: true,
          OR: [
            { cnhExpiresAt: due },
            { companyIntegrationExpiresAt: due },
            { clientIntegrationExpiresAt: due },
            { trainings: { some: { expiresAt: due } } },
          ],
        },
        select: {
          id: true,
          name: true,
          cnhExpiresAt: true,
          companyIntegrationExpiresAt: true,
          clientIntegrationExpiresAt: true,
          trainings: { where: { expiresAt: due }, select: { id: true, name: true, expiresAt: true } },
        },
        take: 2000,
      }),
      this.prisma.vehicle.findMany({
        where: {
          isActive: true,
          OR: [{ crlvExpiresAt: due }, { insuranceExpiresAt: due }, { tachographExpiresAt: due }, { emExpiresAt: due }],
        },
        select: { id: true, plate: true, prefix: true, crlvExpiresAt: true, insuranceExpiresAt: true, tachographExpiresAt: true, emExpiresAt: true },
        take: 2000,
      }),
    ]);
    const items: ExpirationItem[] = [];
    const push = (item: ExpirationItem | null) => item && items.push(item);
    for (const e of employees) {
      const subject = { type: 'EMPLOYEE' as const, id: e.id, name: e.name };
      push(expirationItem('CNH', subject, e.cnhExpiresAt, today, days, timeZone));
      push(expirationItem('INTEGRACAO_EMPRESA', subject, e.companyIntegrationExpiresAt, today, days, timeZone, false));
      push(expirationItem('INTEGRACAO_CLIENTE', subject, e.clientIntegrationExpiresAt, today, days, timeZone, false));
      for (const t of e.trainings) {
        const item = expirationItem('TREINAMENTO', subject, t.expiresAt, today, days, timeZone, false, `Treinamento: ${t.name}`);
        push(item && { ...item, refId: t.id });
      }
    }
    for (const v of vehicles) {
      const subject = { type: 'VEHICLE' as const, id: v.id, name: v.prefix ? `${v.plate} · ${v.prefix}` : v.plate };
      push(expirationItem('CRLV', subject, v.crlvExpiresAt, today, days, timeZone));
      push(expirationItem('SEGURO', subject, v.insuranceExpiresAt, today, days, timeZone));
      push(expirationItem('TACOGRAFO', subject, v.tachographExpiresAt, today, days, timeZone));
      push(expirationItem('ELETROMECANICA', subject, v.emExpiresAt, today, days, timeZone));
    }
    items.sort((a, b) => a.daysLeft - b.daysLeft || a.subject.name.localeCompare(b.subject.name));
    return {
      days,
      today,
      counts: { expired: items.filter((i) => i.state === 'VENCIDO').length, soon: items.filter((i) => i.state === 'VENCE_EM_BREVE').length },
      items,
    };
  }
}

/** Painel de vencimentos (portal): CNH, documentos, laudos, integrações e treinamentos. */
@UseGuards(JwtAuthGuard, RolesGuard)
@Controller('expirations')
export class ExpirationController {
  constructor(private readonly service: ExpirationService) {}

  @Get()
  @Roles(...OPERATION_ROLES)
  list(@Query() query: ExpirationQueryDto) {
    return this.service.list(query.days ?? 30);
  }
}

@Module({ controllers: [ExpirationController], providers: [ExpirationService] })
export class ExpirationModule {}
