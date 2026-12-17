import { Controller, Get, Injectable, NotFoundException, Param, ParseUUIDPipe, Query, Req, UseGuards } from '@nestjs/common';
import type { Request } from 'express';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { PrismaService } from '../prisma/prisma.service';
import { ExpirationService } from '../expiration/expiration';
import { FieldReportsService } from './field-reports';
import { assertManagerSession } from './manager-panel';
import { dashboardTimeZone } from '../dashboard/time-zone';
import { localDay } from '../route/route-rules';

/** Quem vê pelo app (o TST chega aqui como SUPERVISOR). */
const MANAGER_ROLES = ['ADMIN_EMPRESA', 'GESTOR', 'SUPERVISOR'];
const label = (v: { plate: string; prefix: string | null }) => (v.prefix ? `${v.plate} · ${v.prefix}` : v.plate);

/** Preço por litro fora de R$ 2 a R$ 15: provável valor ou litros digitados errado (a mesma regra do portal). */
export function priceLooksWrong(pricePerLiter: number | null): boolean {
  return pricePerLiter != null && (pricePerLiter < 2 || pricePerLiter > 15);
}

/** Período aceito no histórico de inspeções (dias); qualquer outro valor vira 7. */
export function historyDays(raw: unknown): number {
  const n = Number(raw);
  return [1, 7, 30].includes(n) ? n : 7;
}

@Injectable()
export class ManagerReportsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly fuel: FieldReportsService,
    private readonly expirations: ExpirationService,
  ) {}

  /** Inspeção completa: as respostas com os problemas primeiro, fotos, observações, km e assinatura. */
  async inspection(id: string) {
    const timeZone = dashboardTimeZone();
    const c = await this.prisma.checklist.findFirst({
      where: { id },
      select: {
        id: true,
        completedAt: true,
        templateName: true,
        formVersion: true,
        odometerKm: true,
        signedName: true,
        syncWarning: true,
        vehicle: { select: { id: true, plate: true, prefix: true } },
        driver: { select: { id: true, name: true } },
        answers: {
          select: { id: true, itemText: true, categoryName: true, itemIsCritical: true, isCompliant: true, notApplicable: true, textValue: true, numberValue: true, observations: true, photoUrl: true, photoUrls: true },
        },
      },
    });
    if (!c) throw new NotFoundException('Inspeção não encontrada.');
    const rank = (a: { isCompliant: boolean; notApplicable: boolean }) => (!a.isCompliant ? 0 : a.notApplicable ? 2 : 1);
    const answers = [...c.answers].sort((a, b) => rank(a) - rank(b));
    return {
      id: c.id,
      day: c.completedAt ? localDay(c.completedAt, timeZone) : null,
      at: c.completedAt ? new Intl.DateTimeFormat('pt-BR', { timeZone, hour: '2-digit', minute: '2-digit' }).format(c.completedAt) : null,
      template: c.templateName,
      formVersion: c.formVersion,
      vehicle: { id: c.vehicle.id, label: label(c.vehicle) },
      driver: c.driver,
      odometerKm: c.odometerKm,
      signedName: c.signedName,
      warning: c.syncWarning,
      problems: c.answers.filter((a) => !a.isCompliant).length,
      answers: answers.map((a) => ({
        id: a.id,
        item: a.itemText ?? 'Item',
        category: a.categoryName,
        critical: a.itemIsCritical === true,
        status: !a.isCompliant ? 'NAO_CONFORME' : a.notApplicable ? 'NA' : 'CONFORME',
        value: a.textValue ?? (a.numberValue != null ? String(a.numberValue) : null),
        observations: a.observations,
        // "photoUrl": a API devolve o endereço público da foto.
        photoUrl: a.photoUrl,
        // Até 3 fotos do item (a primeira é a mesma de photoUrl).
        photoUrls: a.photoUrls.length ? a.photoUrls : a.photoUrl ? [a.photoUrl] : [],
      })),
    };
  }

  /** Inspeções concluídas no período (as 200 mais recentes), com a contagem de itens não conformes. */
  async inspections(days: number, onlyProblems: boolean) {
    const timeZone = dashboardTimeZone();
    const since = new Date(Date.now() - days * 86_400_000);
    const rows = await this.prisma.checklist.findMany({
      where: {
        completedAt: { gte: since },
        ...(onlyProblems ? { answers: { some: { isCompliant: false } } } : {}),
      },
      orderBy: { completedAt: 'desc' },
      take: 200,
      select: {
        id: true,
        completedAt: true,
        templateName: true,
        vehicle: { select: { plate: true, prefix: true } },
        driver: { select: { name: true } },
        _count: { select: { answers: { where: { isCompliant: false } } } },
      },
    });
    const hour = new Intl.DateTimeFormat('pt-BR', { timeZone, hour: '2-digit', minute: '2-digit' });
    return rows.map((c) => ({
      id: c.id,
      day: c.completedAt ? localDay(c.completedAt, timeZone) : null,
      at: c.completedAt ? hour.format(c.completedAt) : null,
      template: c.templateName,
      vehicle: label(c.vehicle),
      driver: c.driver.name,
      problems: c._count.answers,
    }));
  }

  /** Abastecimentos dos últimos 30 dias (o mesmo cálculo de consumo do portal), com o preço suspeito marcado. */
  async fuelRecords() {
    const timeZone = dashboardTimeZone();
    const data = await this.fuel.listFuel({ period: '30d' } as never);
    return {
      totals: data.totals,
      vehicles: data.vehicles.slice(0, 20).map((v) => ({ label: label(v.vehicle), count: v.count, liters: v.liters, totalCost: v.totalCost, kmPerLiter: v.kmPerLiter })),
      records: data.records.slice(0, 100).map((r) => ({
        id: r.id,
        day: localDay(new Date(r.filledAt), timeZone),
        vehicle: label(r.vehicle),
        driver: r.driver.name,
        odometerKm: r.odometerKm,
        liters: r.liters,
        totalCost: r.totalCost,
        pricePerLiter: r.pricePerLiter,
        priceWarning: priceLooksWrong(r.pricePerLiter),
        kmPerLiter: r.kmPerLiter,
        fullTank: r.fullTank,
        station: r.station,
      })),
    };
  }

  /** Vencimentos dos próximos 60 dias (CNH, treinamentos, integrações e documentos dos veículos). */
  expiring() {
    return this.expirations.list(60);
  }
}

/** Inspeção, abastecimentos e vencimentos no app (supervisor, gestor, administrador e TST). */
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(...MANAGER_ROLES)
@Controller('mobile/gestao')
export class ManagerReportsController {
  constructor(private readonly service: ManagerReportsService) {}

  @Get('inspecoes')
  inspections(@Query('dias') dias: string | undefined, @Query('problemas') problemas: string | undefined, @Req() req: Request) {
    assertManagerSession(req.user as { channel?: string | null });
    return this.service.inspections(historyDays(dias), problemas === '1' || problemas === 'true');
  }

  @Get('inspecoes/:id')
  inspection(@Param('id', ParseUUIDPipe) id: string, @Req() req: Request) {
    assertManagerSession(req.user as { channel?: string | null });
    return this.service.inspection(id);
  }

  @Get('abastecimentos')
  fuel(@Req() req: Request) {
    assertManagerSession(req.user as { channel?: string | null });
    return this.service.fuelRecords();
  }

  @Get('vencimentos')
  expiring(@Req() req: Request) {
    assertManagerSession(req.user as { channel?: string | null });
    return this.service.expiring();
  }
}
