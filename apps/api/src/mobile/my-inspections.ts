import { BadRequestException, Body, Controller, ForbiddenException, Get, Injectable, NotFoundException, Param, ParseUUIDPipe, Put, Query, Req, UseGuards } from '@nestjs/common';
import { ClsService } from 'nestjs-cls';
import { IsInt, IsOptional, IsString, Max, MaxLength, Min } from 'class-validator';
import type { Request } from 'express';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { PrismaService } from '../prisma/prisma.service';
import { raiseMileageWhere } from '../common/mileage';
import { recordSubmissionIssue } from '../common/submission-issues';
import { dashboardTimeZone } from '../dashboard/time-zone';

/** Até quantas horas depois da inspeção o motorista corrige o km dela no app (igual à rota). Depois, só o gestor. */
export const KM_EDIT_HOURS = 48;

export class InspectionKmDto {
  @IsInt({ message: 'Informe o km do painel (número inteiro).' })
  @Min(0)
  @Max(9_999_999, { message: 'O km está alto demais. Confira o número.' })
  odometerKm: number;

  @IsOptional()
  @IsString()
  @MaxLength(300)
  note?: string | null;
}

/** O motorista ainda pode corrigir o km desta inspeção? */
export function canEditKm(completedAt: Date, now = new Date()): boolean {
  return now.getTime() - completedAt.getTime() <= KM_EDIT_HOURS * 60 * 60 * 1000;
}

const PAGE = 20;
const label = (v: { plate: string; prefix: string | null }) => (v.prefix ? `${v.plate} · ${v.prefix}` : v.plate);

/** Resultado de um item da inspeção, como o app mostra. */
export function answerResult(answer: { isCompliant: boolean; notApplicable: boolean }): 'CONFORME' | 'NAO_CONFORME' | 'NA' {
  if (answer.notApplicable) return 'NA';
  return answer.isCompliant ? 'CONFORME' : 'NAO_CONFORME';
}

/**
 * Histórico de inspeções do próprio motorista no app, de qualquer celular: vem do servidor, então aparece ao entrar
 * em outro aparelho. Só as do colaborador ligado ao usuário logado.
 */
@Injectable()
export class MyInspectionsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly cls: ClsService,
  ) {}

  private async driverId(userId: string): Promise<string> {
    const account = await this.prisma.user.findFirst({ where: { id: userId }, select: { employeeId: true } });
    if (!account?.employeeId) throw new BadRequestException('Seu usuário não está vinculado a um colaborador. Peça ao gestor para fazer o vínculo.');
    const employee = await this.prisma.employee.findFirst({ where: { id: account.employeeId }, select: { id: true } });
    if (!employee) throw new ForbiddenException('Cadastro de colaborador não encontrado. Procure o gestor.');
    return employee.id;
  }

  /** Página do histórico (mais recentes primeiro). [cursor]: id da última inspeção da página anterior. */
  async list(userId: string, cursor?: string) {
    const driverId = await this.driverId(userId);
    const rows = await this.prisma.checklist.findMany({
      where: { driverId, completedAt: { not: null } },
      orderBy: [{ completedAt: 'desc' }, { id: 'desc' }],
      take: PAGE + 1,
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
      select: {
        id: true,
        completedAt: true,
        odometerKm: true,
        deviceInfo: true,
        vehicle: { select: { plate: true, prefix: true } },
        template: { select: { name: true } },
        answers: { select: { isCompliant: true, notApplicable: true, nonConformity: { select: { id: true } } } },
      },
    });
    const page = rows.slice(0, PAGE);
    return {
      items: page.map((row) => ({
        id: row.id,
        completedAt: row.completedAt!.toISOString(),
        vehicleLabel: label(row.vehicle),
        templateName: row.template.name,
        items: row.answers.length,
        nonCompliant: row.answers.filter((a) => answerResult(a) === 'NAO_CONFORME').length,
        ncsOpened: row.answers.filter((a) => a.nonConformity).length,
        odometerKm: row.odometerKm,
        deviceInfo: row.deviceInfo,
      })),
      nextCursor: rows.length > PAGE ? page[page.length - 1].id : null,
    };
  }

  /** Uma inspeção do motorista com os itens respondidos (para conferir o que marcou). */
  async detail(userId: string, id: string) {
    const driverId = await this.driverId(userId);
    const row = await this.prisma.checklist.findFirst({
      where: { id, driverId, completedAt: { not: null } },
      select: {
        id: true,
        startedAt: true,
        completedAt: true,
        odometerKm: true,
        deviceInfo: true,
        vehicle: { select: { plate: true, prefix: true, mileage: true } },
        template: { select: { name: true } },
        answers: {
          select: {
            isCompliant: true,
            notApplicable: true,
            textValue: true,
            numberValue: true,
            observations: true,
            itemText: true,
            categoryName: true,
            item: { select: { text: true, order: true, category: { select: { name: true, order: true } } } },
            nonConformity: { select: { status: true } },
          },
        },
      },
    });
    if (!row) throw new NotFoundException('Inspeção não encontrada.');
    const items = row.answers
      .map((a) => ({
        category: a.categoryName ?? a.item.category?.name ?? 'Itens',
        categoryOrder: a.item.category?.order ?? 0,
        order: a.item.order,
        text: a.itemText ?? a.item.text,
        result: answerResult(a),
        value: a.textValue ?? (a.numberValue != null ? String(a.numberValue) : null),
        observations: a.observations,
        ncStatus: a.nonConformity?.status ?? null,
      }))
      .sort((x, y) => x.categoryOrder - y.categoryOrder || x.order - y.order)
      .map(({ categoryOrder: _c, order: _o, ...item }) => item);
    return {
      id: row.id,
      startedAt: row.startedAt.toISOString(),
      completedAt: row.completedAt!.toISOString(),
      vehicleLabel: label(row.vehicle),
      templateName: row.template.name,
      odometerKm: row.odometerKm,
      deviceInfo: row.deviceInfo,
      // O app mostra "Corrigir km" (ou "Informar km") só no prazo, com o último km do veículo para comparar.
      kmEditable: canEditKm(row.completedAt!),
      vehicleMileage: row.vehicle.mileage,
      items,
    };
  }

  /**
   * O motorista corrige (ou informa, se esqueceu) o km da própria inspeção, até [KM_EDIT_HOURS] horas depois. O km do
   * veículo só sobe e só com salto plausível. O gestor é avisado no Painel do dia com o km antigo, o novo e o motivo.
   */
  async editKm(userId: string, id: string, dto: InspectionKmDto) {
    const driverId = await this.driverId(userId);
    const row = await this.prisma.checklist.findFirst({
      where: { id, driverId, completedAt: { not: null } },
      select: { id: true, clientId: true, completedAt: true, odometerKm: true, vehicleId: true },
    });
    if (!row) throw new NotFoundException('Inspeção não encontrada.');
    if (!canEditKm(row.completedAt!)) throw new BadRequestException(`Inspeções com mais de ${KM_EDIT_HOURS} horas só podem ser corrigidas pelo gestor, no portal.`);
    if (row.odometerKm === dto.odometerKm) return { id: row.id, odometerKm: row.odometerKm, changed: false };
    const note = dto.note?.replace(/\s+/g, ' ').trim() || null;
    await this.prisma.$transaction(async (tx) => {
      await tx.checklist.update({ where: { id: row.id }, data: { odometerKm: dto.odometerKm } });
      await tx.vehicle.updateMany({ where: raiseMileageWhere(row.vehicleId, dto.odometerKm), data: { mileage: dto.odometerKm } });
    });
    const tenantId = this.cls.get<string>('tenantId');
    if (tenantId) {
      const when = row.completedAt!.toLocaleString('pt-BR', { timeZone: dashboardTimeZone(), day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
      const from = row.odometerKm == null ? 'sem km' : `${row.odometerKm.toLocaleString('pt-BR')} km`;
      await recordSubmissionIssue(this.prisma, tenantId, {
        kind: 'KM_INSPECAO',
        clientId: row.clientId ?? row.id,
        userId,
        vehicleId: row.vehicleId,
        reason: `Km da inspeção de ${when}: ${from} → ${dto.odometerKm.toLocaleString('pt-BR')} km${note ? `. Motivo: ${note}` : ''}`,
        accepted: true,
      });
    }
    return { id: row.id, odometerKm: dto.odometerKm, changed: true };
  }
}

@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('ADMIN_EMPRESA', 'GESTOR', 'SUPERVISOR', 'MOTORISTA')
@Controller('mobile/my-inspections')
export class MyInspectionsController {
  constructor(private readonly service: MyInspectionsService) {}

  @Get()
  list(@Req() req: Request, @Query('cursor') cursor?: string) {
    if (cursor && !/^[0-9a-f-]{36}$/i.test(cursor)) throw new BadRequestException('Cursor inválido.');
    return this.service.list((req.user as { id: string }).id, cursor || undefined);
  }

  /** O motorista corrige ou informa o km da própria inspeção (até 48 h depois). O gestor é avisado no portal. */
  @Put(':id/km')
  editKm(@Req() req: Request, @Param('id', ParseUUIDPipe) id: string, @Body() dto: InspectionKmDto) {
    return this.service.editKm((req.user as { id: string }).id, id, dto);
  }

  @Get(':id')
  detail(@Req() req: Request, @Param('id', ParseUUIDPipe) id: string) {
    return this.service.detail((req.user as { id: string }).id, id);
  }
}
