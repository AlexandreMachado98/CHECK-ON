import { Body, Controller, Get, HttpCode, Injectable, Logger, Module, NotFoundException, Param, ParseUUIDPipe, Patch, Post, Query, Req, UseGuards } from '@nestjs/common';
import type { Request } from 'express';
import { createHash } from 'crypto';
import { IsIn, IsOptional, IsString, MaxLength } from 'class-validator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { PrismaService } from '../prisma/prisma.service';

/** Tamanho máximo guardado da mensagem e do detalhe (rastro), para não encher o banco. */
const MAX_MESSAGE = 500;
const MAX_DETAIL = 4000;
/** Envios do portal/app por usuário por minuto (um erro em laço não inunda a tabela). */
const CLIENT_LIMIT_PER_MINUTE = 20;
/** Erros guardados por até 90 dias depois da última vez que aconteceram. */
const KEEP_DAYS = 90;

export type ErrorSource = 'API' | 'PORTAL' | 'APP';
export type ErrorInput = {
  source: ErrorSource;
  message: string;
  detail?: string | null;
  path?: string | null;
  method?: string | null;
  status?: number | null;
  appVersion?: string | null;
  userAgent?: string | null;
  tenantId?: string | null;
  userId?: string | null;
};

/**
 * Tira dados pessoais e variáveis do texto antes de guardar: e-mails, CPFs, telefones, tokens, ids e números longos.
 * Assim o mesmo erro com ids diferentes vira uma linha só (com a contagem), e nada pessoal fica registrado.
 */
export function scrub(text: string): string {
  return text
    .replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, '<email>')
    .replace(/\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi, ':id')
    .replace(/\beyJ[\w-]+\.[\w-]+\.[\w-]+/g, '<token>')
    .replace(/Bearer\s+\S+/gi, 'Bearer <token>')
    .replace(/\b\d{3}\.?\d{3}\.?\d{3}-?\d{2}\b/g, '<cpf>')
    .replace(/\b\d{6,}\b/g, '<n>');
}

/** Rota sem a parte da consulta (?a=b) e com ids trocados por ":id". */
export function cleanPath(path: string | null | undefined): string | null {
  if (!path) return null;
  return scrub(path.split('?')[0]).slice(0, 300);
}

/** Assinatura do erro: origem + primeira linha da mensagem + rota (sem ids). */
export function fingerprintOf(e: Pick<ErrorInput, 'source' | 'message' | 'path'>): string {
  const firstLine = scrub(e.message).split('\n')[0].slice(0, 200);
  return createHash('sha1').update(`${e.source}|${firstLine}|${cleanPath(e.path) ?? ''}`).digest('hex');
}

@Injectable()
export class ErrorLogService {
  private readonly logger = new Logger('Erros');
  private readonly perUser = new Map<string, { minute: number; count: number }>();

  constructor(private readonly prisma: PrismaService) {}

  /** Guarda (ou soma) o erro. Nunca lança: registrar um erro não pode virar outro erro. */
  async record(e: ErrorInput): Promise<void> {
    try {
      const message = scrub(e.message || 'Erro sem mensagem').slice(0, MAX_MESSAGE);
      const data = {
        source: e.source,
        message,
        detail: e.detail ? scrub(e.detail).slice(0, MAX_DETAIL) : null,
        path: cleanPath(e.path),
        method: e.method?.slice(0, 10) ?? null,
        status: e.status ?? null,
        appVersion: e.appVersion?.slice(0, 40) ?? null,
        userAgent: e.userAgent?.slice(0, 200) ?? null,
        tenantId: e.tenantId ?? null,
        userId: e.userId ?? null,
      };
      const fingerprint = fingerprintOf(e);
      await this.prisma.errorEvent.upsert({
        where: { fingerprint },
        create: { fingerprint, ...data },
        // Voltou a acontecer: soma, atualiza o último detalhe e reabre se estava resolvido.
        update: { ...data, count: { increment: 1 }, lastSeenAt: new Date(), resolvedAt: null },
      });
      // Limpeza de vez em quando (1 em 50 registros): tira os antigos.
      if (Math.random() < 0.02) {
        await this.prisma.errorEvent.deleteMany({ where: { lastSeenAt: { lt: new Date(Date.now() - KEEP_DAYS * 86_400_000) } } });
      }
    } catch (err) {
      this.logger.warn(`Não foi possível registrar o erro: ${(err as Error).message}`);
    }
  }

  /** Limite por usuário para os envios do portal e do app. */
  allowClient(userId: string): boolean {
    const minute = Math.floor(Date.now() / 60_000);
    const hit = this.perUser.get(userId);
    if (!hit || hit.minute !== minute) {
      this.perUser.set(userId, { minute, count: 1 });
      return true;
    }
    hit.count++;
    return hit.count <= CLIENT_LIMIT_PER_MINUTE;
  }

  /** Lista para o administrador da plataforma: abertos primeiro, mais recentes primeiro. */
  async list(status: 'OPEN' | 'RESOLVED' | 'ALL') {
    const where = status === 'OPEN' ? { resolvedAt: null } : status === 'RESOLVED' ? { resolvedAt: { not: null } } : {};
    const [items, open, last24h] = await Promise.all([
      this.prisma.errorEvent.findMany({ where, orderBy: { lastSeenAt: 'desc' }, take: 200 }),
      this.prisma.errorEvent.count({ where: { resolvedAt: null } }),
      this.prisma.errorEvent.count({ where: { resolvedAt: null, lastSeenAt: { gte: new Date(Date.now() - 86_400_000) } } }),
    ]);
    const tenantIds = [...new Set(items.map((i) => i.tenantId).filter((t): t is string => !!t))];
    const tenants = tenantIds.length
      ? await this.prisma.$queryRaw<{ id: string; name: string }[]>`SELECT id, name FROM "Tenant" WHERE id = ANY(${tenantIds})`
      : [];
    const tenantName = new Map(tenants.map((t) => [t.id, t.name]));
    return { open, last24h, items: items.map((i) => ({ ...i, tenantName: i.tenantId ? tenantName.get(i.tenantId) ?? null : null })) };
  }

  async setResolved(id: string, resolved: boolean) {
    const found = await this.prisma.errorEvent.findUnique({ where: { id }, select: { id: true } });
    if (!found) throw new NotFoundException('Erro não encontrado.');
    return this.prisma.errorEvent.update({ where: { id }, data: { resolvedAt: resolved ? new Date() : null } });
  }
}

export class ClientErrorDto {
  @IsIn(['PORTAL', 'APP'])
  source: 'PORTAL' | 'APP';

  @IsString()
  @MaxLength(2000)
  message: string;

  @IsOptional()
  @IsString()
  @MaxLength(8000)
  detail?: string;

  /** Tela (portal) ou parte do app onde aconteceu. */
  @IsOptional()
  @IsString()
  @MaxLength(500)
  path?: string;

  @IsOptional()
  @IsString()
  @MaxLength(40)
  appVersion?: string;
}

export class ErrorListQuery {
  @IsOptional()
  @IsIn(['OPEN', 'RESOLVED', 'ALL'])
  status?: 'OPEN' | 'RESOLVED' | 'ALL';
}

export class ResolveErrorDto {
  @IsIn([true, false])
  resolved: boolean;
}

type AuthUser = { id: string; tenantId?: string | null };

/** Portal e app mandam os erros deles; o administrador da plataforma vê e marca como resolvido. */
@Controller('errors')
export class ErrorLogController {
  constructor(private readonly service: ErrorLogService) {}

  @Post('client')
  @HttpCode(204)
  @UseGuards(JwtAuthGuard)
  async client(@Body() dto: ClientErrorDto, @Req() req: Request) {
    const user = req.user as AuthUser;
    if (!this.service.allowClient(user.id)) return;
    await this.service.record({
      source: dto.source,
      message: dto.message,
      detail: dto.detail,
      path: dto.path,
      appVersion: dto.appVersion,
      userAgent: req.headers['user-agent'] ?? null,
      tenantId: user.tenantId ?? null,
      userId: user.id,
    });
  }

  @Get()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('SUPER_ADMIN')
  list(@Query() query: ErrorListQuery) {
    return this.service.list(query.status ?? 'OPEN');
  }

  @Patch(':id')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('SUPER_ADMIN')
  resolve(@Param('id', ParseUUIDPipe) id: string, @Body() dto: ResolveErrorDto) {
    return this.service.setResolved(id, dto.resolved);
  }
}

@Module({
  controllers: [ErrorLogController],
  providers: [ErrorLogService],
  exports: [ErrorLogService],
})
export class ErrorLogModule {}
