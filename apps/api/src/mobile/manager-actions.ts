import { BadRequestException, Body, Controller, Get, Injectable, NotFoundException, Param, ParseUUIDPipe, Post, Query, Req, UploadedFile, UseGuards, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import type { Request } from 'express';
import { IsIn, IsOptional } from 'class-validator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { PrismaService } from '../prisma/prisma.service';
import { NcService } from '../nc/nc.service';
import { CreateNcActionDto } from '../nc/dto/create-nc-action.dto';
import { VehicleService } from '../vehicle/vehicle.service';
import { ConfirmExtraShiftDto, ExtraShiftService, RejectExtraShiftDto } from '../assignment/extra-shift';
import { MAX_IMAGE_BYTES } from '../storage/storage.service';
import { ACTIVE_NC_STATUSES } from '../checklist/checklist-rules';
import { DAMAGE_CATEGORIES, type DamageCategory } from './field-reports';
import { assertManagerSession } from './manager-panel';
import { dashboardTimeZone } from '../dashboard/time-zone';
import { localDay } from '../route/route-rules';

/** Quem trata pelo app (o TST chega aqui como SUPERVISOR). */
const MANAGER_ROLES = ['ADMIN_EMPRESA', 'GESTOR', 'SUPERVISOR'];
const SEVERITY_RANK: Record<string, number> = { CRITICAL: 0, HIGH: 1, MEDIUM: 2, LOW: 3 };

export class MobileNcQuery {
  /** ACTIVE (padrão: abertas e em tratativa) ou RESOLVED (resolvidas e fechadas, as mais recentes). */
  @IsOptional()
  @IsIn(['ACTIVE', 'RESOLVED'])
  status?: 'ACTIVE' | 'RESOLVED';
}

export class VehicleStatusDto {
  @IsIn(['LIBERADO', 'BLOQUEADO'], { message: 'Situação inválida: libere ou bloqueie o veículo.' })
  status: 'LIBERADO' | 'BLOQUEADO';
}

type NcRow = {
  id: string;
  severity: string;
  status: string;
  createdAt: Date;
  source: string;
  occurrences: number;
  reportCategory: string | null;
  item: { text: string } | null;
  answer: { itemText: string | null } | null;
  vehicle: { id: string; plate: string; prefix: string | null; status: string } | null;
};

/** Título da NC no app: o item do checklist, ou a avaria relatada pelo motorista. */
export function ncTitle(nc: Pick<NcRow, 'item' | 'answer' | 'reportCategory'>): string {
  return nc.answer?.itemText ?? nc.item?.text ?? `Avaria relatada: ${DAMAGE_CATEGORIES[nc.reportCategory as DamageCategory] ?? 'Avaria'}`;
}

@Injectable()
export class ManagerActionsService {
  constructor(private readonly prisma: PrismaService) {}

  private slim(nc: NcRow, timeZone: string) {
    return {
      id: nc.id,
      title: ncTitle(nc),
      severity: nc.severity,
      status: nc.status,
      source: nc.source,
      occurrences: nc.occurrences,
      since: localDay(nc.createdAt, timeZone),
      vehicle: nc.vehicle ? { id: nc.vehicle.id, label: nc.vehicle.prefix ? `${nc.vehicle.plate} · ${nc.vehicle.prefix}` : nc.vehicle.plate, status: nc.vehicle.status } : null,
    };
  }

  private readonly select = {
    id: true, severity: true, status: true, createdAt: true, source: true, occurrences: true, reportCategory: true,
    item: { select: { text: true } },
    answer: { select: { itemText: true } },
    vehicle: { select: { id: true, plate: true, prefix: true, status: true } },
  } as const;

  /** NCs para tratar no app: as ativas (mais graves primeiro) ou as últimas resolvidas. */
  async list(status: 'ACTIVE' | 'RESOLVED' = 'ACTIVE') {
    const timeZone = dashboardTimeZone();
    const rows = await this.prisma.nonConformity.findMany({
      where: status === 'ACTIVE' ? { status: { in: ACTIVE_NC_STATUSES } } : { status: { in: ['RESOLVED', 'CLOSED'] } },
      orderBy: { createdAt: 'desc' },
      take: status === 'ACTIVE' ? 200 : 50,
      select: this.select,
    });
    const items = rows.map((nc) => this.slim(nc, timeZone));
    if (status === 'ACTIVE') items.sort((a, b) => (SEVERITY_RANK[a.severity] ?? 9) - (SEVERITY_RANK[b.severity] ?? 9));
    return { items };
  }

  /** NC com o que o motorista viu (texto e fotos) e o histórico da tratativa. */
  async detail(id: string) {
    const timeZone = dashboardTimeZone();
    const nc = await this.prisma.nonConformity.findFirst({
      where: { id },
      select: {
        ...this.select,
        notes: true,
        reportText: true,
        reportedByName: true,
        reportPhotoUrls: true,
        answer: { select: { itemText: true, observations: true, photoUrl: true, photoUrls: true, checklist: { select: { completedAt: true, driver: { select: { name: true } } } } } },
        actions: { orderBy: { createdAt: 'asc' }, select: { id: true, userName: true, fromStatus: true, toStatus: true, text: true, photoUrls: true, createdAt: true } },
      },
    });
    if (!nc) throw new NotFoundException('NC não encontrada.');
    const photos = [...new Set([nc.answer?.photoUrl, ...(nc.answer?.photoUrls ?? []), ...(nc.reportPhotoUrls ?? [])].filter((url): url is string => !!url))];
    return {
      ...this.slim(nc, timeZone),
      description: nc.reportText ?? nc.answer?.observations ?? nc.notes ?? null,
      reportedBy: nc.reportedByName ?? nc.answer?.checklist?.driver?.name ?? null,
      // Objetos com "photoUrl": a API devolve o endereço público da foto (PhotoUrlInterceptor).
      photos: photos.map((photoUrl) => ({ photoUrl })),
      actions: nc.actions.map((a) => ({
        id: a.id,
        by: a.userName,
        at: a.createdAt.toISOString(),
        day: localDay(a.createdAt, timeZone),
        fromStatus: a.fromStatus,
        toStatus: a.toStatus,
        text: a.text,
        photos: a.photoUrls.map((photoUrl) => ({ photoUrl })),
      })),
    };
  }
}

/** Tratativas pelo app (supervisor, gestor, administrador e TST): NCs, liberar/bloquear veículo e trabalho fora da escala. */
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(...MANAGER_ROLES)
@Controller('mobile/gestao')
export class ManagerActionsController {
  constructor(
    private readonly service: ManagerActionsService,
    private readonly ncs: NcService,
    private readonly vehicles: VehicleService,
    private readonly extraShifts: ExtraShiftService,
  ) {}

  @Get('ncs')
  list(@Query() query: MobileNcQuery, @Req() req: Request) {
    assertManagerSession(req.user as { channel?: string | null });
    return this.service.list(query.status);
  }

  @Get('ncs/:id')
  detail(@Param('id', ParseUUIDPipe) id: string, @Req() req: Request) {
    assertManagerSession(req.user as { channel?: string | null });
    return this.service.detail(id);
  }

  /** Foto da tratativa (multipart "file", até 4 MB). Devolve { photoUrl } para o registro. */
  @Post('ncs/photos')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: MAX_IMAGE_BYTES } }))
  photo(@UploadedFile() file: { buffer: Buffer; mimetype: string } | undefined, @Req() req: Request) {
    assertManagerSession(req.user as { channel?: string | null });
    if (!file) throw new BadRequestException('Selecione uma foto JPEG, PNG ou WebP de até 4 MB.');
    return this.ncs.uploadPhoto(file);
  }

  /** Registro da tratativa (texto, fotos, nova situação): as mesmas regras do portal. */
  @Post('ncs/:id/actions')
  async action(@Param('id', ParseUUIDPipe) id: string, @Body() dto: CreateNcActionDto, @Req() req: Request) {
    assertManagerSession(req.user as { channel?: string | null });
    await this.ncs.addAction(id, dto, (req.user as { id: string }).id);
    return this.service.detail(id);
  }

  /** Libera ou bloqueia o veículo (supervisor e TST só podem isso no veículo). */
  @Post('vehicles/:id/status')
  async vehicleStatus(@Param('id', ParseUUIDPipe) id: string, @Body() dto: VehicleStatusDto, @Req() req: Request) {
    assertManagerSession(req.user as { channel?: string | null });
    const updated = await this.vehicles.update(id, { status: dto.status } as never);
    return { id: updated.id, status: updated.status };
  }

  @Get('extra-shifts')
  pending(@Req() req: Request) {
    assertManagerSession(req.user as { channel?: string | null });
    return this.extraShifts.list('PENDENTE');
  }

  @Post('extra-shifts/:id/confirm')
  confirm(@Param('id', ParseUUIDPipe) id: string, @Body() dto: ConfirmExtraShiftDto, @Req() req: Request) {
    assertManagerSession(req.user as { channel?: string | null });
    return this.extraShifts.confirm(id, dto, (req.user as { id: string }).id);
  }

  @Post('extra-shifts/:id/reject')
  reject(@Param('id', ParseUUIDPipe) id: string, @Body() dto: RejectExtraShiftDto, @Req() req: Request) {
    assertManagerSession(req.user as { channel?: string | null });
    return this.extraShifts.reject(id, dto, (req.user as { id: string }).id);
  }
}
