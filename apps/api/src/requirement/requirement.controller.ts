import { BadRequestException, Body, Controller, Delete, Get, Param, ParseUUIDPipe, Patch, Post, Req, UploadedFile, UseGuards, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import type { Request } from 'express';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { OPERATION_ROLES, PANEL_ROLES } from '../role/role-definitions';
import { MAX_IMAGE_BYTES } from '../storage/storage.service';
import { RequirementService } from './requirement.service';
import { CompleteActionDto, CreateCheckDto, CreateRequirementDto, SuggestRequirementsDto, UpdateRequirementDto } from './requirement.dto';

const actor = (req: Request) => ({ id: (req.user as { id: string }).id });

/**
 * Matriz de requisitos legais e contratuais. Administrador e gestor cadastram, verificam e tratam
 * as ações; o supervisor consulta.
 */
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(...PANEL_ROLES)
@Controller('requirements')
export class RequirementController {
  constructor(private readonly service: RequirementService) {}

  @Get()
  @Roles(...OPERATION_ROLES)
  list() { return this.service.list(); }

  /** Só as contagens (cartão do painel). */
  @Get('summary')
  @Roles(...OPERATION_ROLES)
  summary() { return this.service.summary(); }

  /** Foto da evidência (multipart "file", JPEG/PNG/WebP até 4 MB). Devolve { photoUrl }. */
  @Post('photos')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: MAX_IMAGE_BYTES } }))
  uploadPhoto(@UploadedFile() file?: { buffer: Buffer; mimetype: string }) {
    if (!file) throw new BadRequestException('Selecione uma foto JPEG, PNG ou WebP de até 4 MB.');
    return this.service.uploadPhoto(file);
  }

  /** Cria os requisitos sugeridos que faltam na matriz. */
  @Post('suggested')
  suggest(@Body() dto: SuggestRequirementsDto) { return this.service.suggest(dto); }

  @Post()
  create(@Body() dto: CreateRequirementDto) { return this.service.create(dto); }

  @Patch('checks/:checkId/action')
  completeAction(@Param('checkId', ParseUUIDPipe) checkId: string, @Body() dto: CompleteActionDto, @Req() req: Request) {
    return this.service.completeAction(checkId, dto, actor(req));
  }

  @Delete('checks/:checkId')
  removeCheck(@Param('checkId', ParseUUIDPipe) checkId: string) { return this.service.removeCheck(checkId); }

  @Get(':id')
  @Roles(...OPERATION_ROLES)
  detail(@Param('id', ParseUUIDPipe) id: string) { return this.service.detail(id); }

  @Patch(':id')
  update(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateRequirementDto) { return this.service.update(id, dto); }

  @Delete(':id')
  remove(@Param('id', ParseUUIDPipe) id: string) { return this.service.remove(id); }

  @Post(':id/checks')
  createCheck(@Param('id', ParseUUIDPipe) id: string, @Body() dto: CreateCheckDto, @Req() req: Request) {
    return this.service.createCheck(id, dto, actor(req));
  }
}
