import { BadRequestException, Body, Controller, Get, HttpStatus, Param, ParseUUIDPipe, Post, Put, Query, Req, Res, UploadedFile, UseGuards, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import type { Request, Response } from 'express';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { OPERATION_ROLES, PANEL_ROLES } from '../role/role-definitions';
import { MAX_IMAGE_BYTES } from '../storage/storage.service';
import { BreathCorrectionDto, BreathDecisionDto, BreathDeviceDto, BreathQueryDto, BreathTestDto } from './breath.dto';
import { BreathService } from './breath.service';

/** Perfis que registram em campo (app). */
const DRIVER_ROLES = ['ADMIN_EMPRESA', 'GESTOR', 'SUPERVISOR', 'MOTORISTA'];
const userId = (req: Request) => (req.user as { id: string }).id;

/** Bafômetro no app: foto e registro (o envio sem internet pode se repetir sem duplicar). */
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(...DRIVER_ROLES)
@Controller('mobile/breath-tests')
export class MobileBreathController {
  constructor(private readonly service: BreathService) {}

  @Post('photos')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: MAX_IMAGE_BYTES } }))
  upload(@UploadedFile() file?: { buffer: Buffer; mimetype: string }) {
    if (!file) throw new BadRequestException('Selecione uma foto JPEG, PNG ou WebP de até 4 MB.');
    return this.service.uploadPhoto(file);
  }

  /** 201 ao criar; 200 se já tinha recebido. */
  @Post()
  async save(@Body() dto: BreathTestDto, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const result = await this.service.save(dto, { id: userId(req), deviceInfo: req.get('x-device-info') });
    if (result.result !== 'CREATED') res.status(HttpStatus.OK);
    return result;
  }
}

/** Bafômetro no portal: hoje, histórico, fotos (só com login), decisão e correção do gestor. */
@UseGuards(JwtAuthGuard, RolesGuard)
@Controller('breath-tests')
export class BreathController {
  constructor(private readonly service: BreathService) {}

  @Get()
  @Roles(...OPERATION_ROLES)
  report(@Query() query: BreathQueryDto) {
    return this.service.report(query);
  }

  @Get('today')
  @Roles(...OPERATION_ROLES)
  today() {
    return this.service.today();
  }

  @Get('pending')
  @Roles(...OPERATION_ROLES)
  pending() {
    return this.service.pending();
  }

  @Get(':id/photo')
  @Roles(...OPERATION_ROLES)
  photo(@Param('id', ParseUUIDPipe) id: string, @Res() res: Response) {
    return this.send(id, 'photo', res);
  }

  @Get(':id/signature')
  @Roles(...OPERATION_ROLES)
  signature(@Param('id', ParseUUIDPipe) id: string, @Res() res: Response) {
    return this.send(id, 'signature', res);
  }

  @Put(':id/decision')
  @Roles(...PANEL_ROLES)
  decide(@Param('id', ParseUUIDPipe) id: string, @Body() dto: BreathDecisionDto, @Req() req: Request) {
    return this.service.decide(id, dto, userId(req));
  }

  @Put(':id/correction')
  @Roles(...PANEL_ROLES)
  correct(@Param('id', ParseUUIDPipe) id: string, @Body() dto: BreathCorrectionDto, @Req() req: Request) {
    return this.service.correct(id, dto, userId(req));
  }

  private async send(id: string, kind: 'photo' | 'signature', res: Response) {
    const file = await this.service.image(id, kind);
    res.setHeader('Content-Type', file.contentType);
    if (file.length) res.setHeader('Content-Length', String(file.length));
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    file.body.on('error', () => res.destroy());
    file.body.pipe(res);
  }
}

@UseGuards(JwtAuthGuard, RolesGuard)
@Controller('breath-devices')
export class BreathDevicesController {
  constructor(private readonly service: BreathService) {}

  @Get()
  @Roles(...OPERATION_ROLES)
  list() {
    return this.service.devices();
  }

  @Post()
  @Roles(...PANEL_ROLES)
  create(@Body() dto: BreathDeviceDto) {
    return this.service.saveDevice(dto);
  }

  @Put(':id')
  @Roles(...PANEL_ROLES)
  update(@Param('id', ParseUUIDPipe) id: string, @Body() dto: BreathDeviceDto) {
    return this.service.saveDevice(dto, id);
  }
}
