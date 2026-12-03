import { BadRequestException, Controller, ForbiddenException, Get, Injectable, NotFoundException, Param, ParseUUIDPipe, Query, Req, UseGuards } from '@nestjs/common';
import type { Request } from 'express';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { PrismaService } from '../prisma/prisma.service';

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
  constructor(private readonly prisma: PrismaService) {}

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
        vehicle: { select: { plate: true, prefix: true } },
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
      items,
    };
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

  @Get(':id')
  detail(@Req() req: Request, @Param('id', ParseUUIDPipe) id: string) {
    return this.service.detail((req.user as { id: string }).id, id);
  }
}
