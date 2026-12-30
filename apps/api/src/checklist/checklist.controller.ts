import { Controller, Get, Post, Body, Param, Delete, UseGuards, Req, Res, Query, HttpCode, HttpStatus, UploadedFile, UseInterceptors, BadRequestException } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { MAX_IMAGE_BYTES } from '../storage/storage.service';
import type { Request, Response } from 'express';
import { ChecklistService } from './checklist.service';
import { ChecklistSignatureService, SIGNER_ROLES } from './checklist-signature.service';
import { ChecklistExecutionService, AuthenticatedUser } from './checklist-execution.service';
import { SubmitChecklistDto, SyncChecklistsDto } from './dto/submit-checklist.dto';
import { ChecklistPageQueryDto } from '../common/pagination';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { OPERATION_ROLES, PANEL_ROLES } from '../role/role-definitions';

/** Perfis que executam checklists em campo (app) ou registram pelo painel. */
const EXECUTION_ROLES = ['ADMIN_EMPRESA', 'GESTOR', 'SUPERVISOR', 'MOTORISTA'];

@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(...PANEL_ROLES)
@Controller('checklists')
export class ChecklistController {
  constructor(
    private readonly service: ChecklistService,
    private readonly execution: ChecklistExecutionService,
    private readonly signatures: ChecklistSignatureService,
  ) {}

  /**
   * Envia uma execução completa (cabeçalho + respostas).
   * 201 quando criada; 200 quando o clientId já tinha sido processado.
   */
  @Post('submit')
  @Roles(...EXECUTION_ROLES)
  async submit(
    @Body() dto: SubmitChecklistDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const result = await this.execution.submit(dto, withDevice(req));
    if (result.status === 'DUPLICATE') res.status(HttpStatus.OK);
    return result;
  }

  /**
   * Envia uma foto de evidência (campo multipart "file", JPEG, PNG ou WebP, até 4 MB).
   * Devolve { photoUrl }, que vai no campo photoUrl da resposta do item.
   */
  @Post('photos')
  @Roles(...EXECUTION_ROLES)
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: MAX_IMAGE_BYTES } }))
  uploadPhoto(@UploadedFile() file?: { buffer: Buffer; mimetype: string }) {
    if (!file) throw new BadRequestException('Selecione uma foto JPEG, PNG ou WebP de até 4 MB.');
    return this.execution.uploadPhoto(file);
  }

  /** Recebe um lote de execuções feitas offline. Cada item retorna seu próprio status. */
  @Post('sync')
  @Roles(...EXECUTION_ROLES)
  @HttpCode(HttpStatus.OK)
  async sync(@Body() dto: SyncChecklistsDto, @Req() req: Request) {
    return { results: await this.execution.sync(dto.checklists, withDevice(req)) };
  }

  /**
   * Lista paginada { items, total, page, pageSize } (tela de Inspeções). Sem ?page= vem a 1ª página:
   * a lista completa com todas as respostas ficava pesada demais com o tempo.
   * Inspeções só nascem pelo /submit (app ou painel); não há criação nem edição "solta".
   */
  @Get()
  @Roles(...OPERATION_ROLES)
  findAll(@Query() query: ChecklistPageQueryDto) {
    return this.service.findPage(query);
  }

  /** Assinatura salva do responsável logado (Supervisor/TST): para assinar a conferência dos checklists. */
  @Get('signature/me')
  @Roles(...OPERATION_ROLES)
  mySignature(@Req() req: Request) {
    const user = req.user as AuthenticatedUser;
    return this.signatures.mine(user.id, user.role);
  }

  /** Grava a assinatura do responsável (campo multipart "file": PNG desenhado na tela ou imagem importada). */
  @Post('signature/me')
  @Roles(...SIGNER_ROLES)
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: MAX_IMAGE_BYTES } }))
  saveMySignature(@Req() req: Request, @UploadedFile() file?: { buffer: Buffer; mimetype: string }) {
    const user = req.user as AuthenticatedUser;
    return this.signatures.saveMine({ id: user.id, role: user.role, tenantId: user.tenantId }, file);
  }

  @Delete('signature/me')
  @Roles(...SIGNER_ROLES)
  removeMySignature(@Req() req: Request) {
    return this.signatures.removeMine((req.user as AuthenticatedUser).id);
  }

  @Get(':id')
  @Roles(...OPERATION_ROLES)
  async findOne(@Param('id') id: string) {
    const record = await this.service.findOne(id);
    return { ...record, signatures: await this.signatures.list(id) };
  }

  /** Conferência do checklist: o Supervisor ou o TST assina com a assinatura salva. Basta um dos dois. */
  @Post(':id/sign')
  @Roles(...SIGNER_ROLES)
  sign(@Param('id') id: string, @Req() req: Request) {
    const user = req.user as AuthenticatedUser;
    return this.signatures.sign(id, { id: user.id, role: user.role, tenantId: user.tenantId, ip: req.ip ?? null, userAgent: req.get('user-agent') ?? null });
  }

  /**
   * Exclui a inspeção (com respostas, fotos, assinatura e as NCs abertas por ela). Não tem como desfazer:
   * administrador e gestor da empresa. Supervisor recebe 403.
   */
  @Delete(':id')
  @Roles(...PANEL_ROLES)
  remove(@Param('id') id: string) { return this.service.remove(id); }
}

/** Usuário do token + o aparelho informado pelo aplicativo (texto curto, só para auditoria). */
function withDevice(req: Request): AuthenticatedUser {
  const header = req.get('x-device-info');
  // Cabeçalhos HTTP chegam como latin1: "·" ou "é" em UTF-8 viram "Â·"/"Ã©". Recupera o texto original.
  const raw = header ? decodeHeader(header) : '';
  const deviceInfo = raw.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 200) || null;
  return { ...(req.user as AuthenticatedUser), deviceInfo };
}

function decodeHeader(value: string): string {
  const utf8 = Buffer.from(value, 'latin1').toString('utf8');
  return utf8.includes('\uFFFD') ? value : utf8;
}
