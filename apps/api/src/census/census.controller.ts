import { BadRequestException, Body, Controller, Delete, Get, HttpCode, HttpStatus, Param, ParseUUIDPipe, Patch, Post, Put, Query, Req, UploadedFile, UseGuards, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import type { Request } from 'express';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { PANEL_ROLES } from '../role/role-definitions';
import { clientIp } from '../common/client-ip';
import { EsgTenantGuard } from '../esg/esg.controller';
import { CensusService } from './census.service';
import { CensusActionDto, CensusActionPatchDto, CensusDto, CensusEvidenceDto, CensusPatchDto, CensusQuery, CensusValidationDto, DpoDto, EvidenceDateDto, PublicCensusDto } from './census.dto';

const actor = (req: Request) => ({ id: (req.user as { id: string }).id });
const yearOf = (q: CensusQuery) => (q.year ? Number(q.year) : undefined);
const FILE_LIMIT = { limits: { fileSize: 4 * 1024 * 1024 } };

/** Censo de Diversidade e Inclusão no portal: só gestor e administrador da empresa (e o super admin numa empresa). */
@UseGuards(JwtAuthGuard, RolesGuard, EsgTenantGuard)
@Roles(...PANEL_ROLES)
@Controller('censo')
export class CensusController {
  constructor(private readonly census: CensusService) {}

  @Get('logo') logo() { return this.census.logo(); }
  @Put('logo') @UseInterceptors(FileInterceptor('file', FILE_LIMIT))
  setLogo(@UploadedFile() file: { buffer: Buffer; mimetype: string } | undefined, @Req() req: Request) { return this.census.setLogo(file, actor(req)); }

  @Get('censuses') list(@Query() q: CensusQuery) { return this.census.censuses({ year: yearOf(q), unit: q.unit }); }
  @Post('censuses') save(@Body() dto: CensusDto, @Req() req: Request) { return this.census.saveCensus(dto, actor(req)); }
  @Get('analysis/status') aiStatus() { return this.census.aiStatus(); }
  @Post('censuses/:id/analysis') @HttpCode(HttpStatus.OK) analysis(@Param('id', ParseUUIDPipe) id: string, @Req() req: Request) { return this.census.aiAnalysis(id, actor(req)); }
  @Post('template/vistec-2027') template(@Req() req: Request) { return this.census.createVistecTemplate(actor(req)); }
  @Get('censuses/:id') one(@Param('id', ParseUUIDPipe) id: string) { return this.census.census(id); }
  @Put('censuses/:id') update(@Param('id', ParseUUIDPipe) id: string, @Body() dto: CensusPatchDto, @Req() req: Request) { return this.census.updateCensus(id, dto, actor(req)); }
  @Delete('censuses/:id') remove(@Param('id', ParseUUIDPipe) id: string, @Req() req: Request) { return this.census.remove(id, actor(req)); }
  @Post('censuses/:id/duplicate') duplicate(@Param('id', ParseUUIDPipe) id: string, @Req() req: Request) { return this.census.duplicate(id, actor(req)); }
  @Post('censuses/:id/dpo') @HttpCode(HttpStatus.OK) dpo(@Param('id', ParseUUIDPipe) id: string, @Body() dto: DpoDto, @Req() req: Request) { return this.census.dpoApprove(id, dto, actor(req)); }
  @Post('censuses/:id/publish') @HttpCode(HttpStatus.OK) publish(@Param('id', ParseUUIDPipe) id: string, @Req() req: Request) { return this.census.setStatus(id, 'publish', actor(req)); }
  @Post('censuses/:id/close') @HttpCode(HttpStatus.OK) close(@Param('id', ParseUUIDPipe) id: string, @Req() req: Request) { return this.census.setStatus(id, 'close', actor(req)); }
  @Post('censuses/:id/reopen') @HttpCode(HttpStatus.OK) reopen(@Param('id', ParseUUIDPipe) id: string, @Req() req: Request) { return this.census.setStatus(id, 'reopen', actor(req)); }
  @Post('censuses/:id/purge') @HttpCode(HttpStatus.OK) purge(@Param('id', ParseUUIDPipe) id: string, @Req() req: Request) { return this.census.purge(id, actor(req)); }
  @Put('censuses/:id/validation') validation(@Param('id', ParseUUIDPipe) id: string, @Body() dto: CensusValidationDto, @Req() req: Request) { return this.census.saveValidation(id, dto, actor(req)); }
  @Get('censuses/:id/results') results(@Param('id', ParseUUIDPipe) id: string) { return this.census.results(id); }
  @Get('censuses/:id/report') report(@Param('id', ParseUUIDPipe) id: string) { return this.census.report(id); }
  @Post('censuses/:id/suggest-actions') @HttpCode(HttpStatus.OK) suggest(@Param('id', ParseUUIDPipe) id: string, @Req() req: Request) { return this.census.suggestActions(id, actor(req)); }
  @Post('censuses/:id/esg-evidence') @HttpCode(HttpStatus.OK) esg(@Param('id', ParseUUIDPipe) id: string, @Req() req: Request) { return this.census.esgEvidence(id, actor(req)); }

  @Get('history') history(@Query() q: CensusQuery) { return this.census.history({ unit: q.unit }); }
  @Get('audit') audit(@Query('limit') limit?: string) { return this.census.auditLog(Number(limit) || 200); }

  @Get('evidences') evidences(@Query() q: CensusQuery) { return this.census.evidences(yearOf(q)); }
  @Post('evidences') createEvidence(@Body() dto: CensusEvidenceDto, @Req() req: Request) { return this.census.createEvidence(dto, actor(req)); }
  @Patch('evidences/:id/date') evidenceDate(@Param('id', ParseUUIDPipe) id: string, @Body() dto: EvidenceDateDto, @Req() req: Request) { return this.census.setEvidenceDate(id, dto.date, actor(req)); }
  @Delete('evidences/:id') removeEvidence(@Param('id', ParseUUIDPipe) id: string, @Req() req: Request) { return this.census.removeEvidence(id, actor(req)); }
  @Post('upload') @UseInterceptors(FileInterceptor('file', FILE_LIMIT))
  upload(@UploadedFile() file: { buffer: Buffer; mimetype: string } | undefined) { return this.census.uploadEvidence(file); }

  @Get('actions') actions(@Query() q: CensusQuery) { return this.census.actions(yearOf(q)); }
  @Post('actions') createAction(@Body() dto: CensusActionDto, @Req() req: Request) { return this.census.createAction(dto, actor(req)); }
  @Patch('actions/:id') updateAction(@Param('id', ParseUUIDPipe) id: string, @Body() dto: CensusActionPatchDto, @Req() req: Request) { return this.census.updateAction(id, dto, actor(req)); }
  @Delete('actions/:id') removeAction(@Param('id', ParseUUIDPipe) id: string, @Req() req: Request) { return this.census.removeAction(id, actor(req)); }
}

const TOKEN = /^[A-Za-z0-9_-]{10,60}$/;

/** Censo pelo link público: anônimo, sem login. */
@Controller('public/censo')
export class CensusPublicController {
  constructor(private readonly census: CensusService) {}

  @Get(':token') view(@Param('token') token: string) {
    if (!TOKEN.test(token)) throw new BadRequestException('Link inválido.');
    return this.census.publicView(token);
  }

  @Post(':token') submit(@Param('token') token: string, @Body() dto: PublicCensusDto, @Req() req: Request) {
    if (!TOKEN.test(token)) throw new BadRequestException('Link inválido.');
    return this.census.publicSubmit(token, dto, clientIp(req));
  }
}
