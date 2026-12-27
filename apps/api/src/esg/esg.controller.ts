import { BadRequestException, Body, CanActivate, Controller, ExecutionContext, ForbiddenException, Injectable, Delete, Get, HttpCode, HttpStatus, Param, ParseUUIDPipe, Patch, Post, Put, Query, Req, UploadedFile, UseGuards, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import type { Request } from 'express';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { PANEL_ROLES } from '../role/role-definitions';
import { MAX_IMAGE_BYTES } from '../storage/storage.service';
import { clientIp } from '../common/client-ip';
import { EsgService } from './esg.service';
import {
  ActionPlanDto, ActionPlanPatchDto, ConsultationDto, EvidenceDateDto, FromPrioritiesDto, GroupDto, GroupPatchDto, PublicResponseDto, QuestionImportDto, QuestionLinkDto, SettingsDto, SurveyDto, TopicDto, TopicImportDto, ValidateLinksDto, ValidationDto, YearQuery,
} from './esg.dto';

/**
 * Isolamento entre empresas: o módulo só abre com uma empresa no login (o filtro do banco depende dela).
 * O super admin sem empresa escolhida não vê dados de nenhuma.
 */
@Injectable()
export class EsgTenantGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const user = context.switchToHttp().getRequest<Request>().user as { tenantId?: string | null } | undefined;
    if (!user?.tenantId) throw new ForbiddenException('Entre numa empresa para usar a Materialidade ESG.');
    return true;
  }
}

const actor = (req: Request) => ({ id: (req.user as { id: string }).id });
const yearOf = (q: YearQuery) => (q.year ? Number(q.year) : new Date().getFullYear());

/** Materialidade ESG no portal: só gestor e administrador da empresa (e o super admin). */
@UseGuards(JwtAuthGuard, RolesGuard, EsgTenantGuard)
@Roles(...PANEL_ROLES)
@Controller('esg')
export class EsgController {
  constructor(private readonly esg: EsgService) {}

  @Get('overview') overview(@Query() q: YearQuery) { return this.esg.overview(yearOf(q)); }
  @Get('years') years() { return this.esg.years(); }
  @Get('settings') settings() { return this.esg.settings(); }
  @Put('settings') saveSettings(@Body() dto: SettingsDto, @Req() req: Request) { return this.esg.saveSettings(dto, actor(req)); }

  @Get('groups') groups() { return this.esg.groups(); }
  /** Respostas recebidas por público nos questionários do ano (para ver quem foi ouvido). */
  @Get('groups/coverage') groupCoverage(@Query() q: YearQuery) { return this.esg.groupCoverage(yearOf(q)); }
  @Post('groups') createGroup(@Body() dto: GroupDto, @Req() req: Request) { return this.esg.createGroup(dto, actor(req)); }
  @Patch('groups/:id') updateGroup(@Param('id', ParseUUIDPipe) id: string, @Body() dto: GroupPatchDto, @Req() req: Request) { return this.esg.updateGroup(id, dto, actor(req)); }
  @Delete('groups/:id') removeGroup(@Param('id', ParseUUIDPipe) id: string, @Req() req: Request) { return this.esg.removeGroup(id, actor(req)); }

  @Get('topics') topics(@Query() q: YearQuery) { return this.esg.topics(yearOf(q)); }
  @Post('topics') createTopic(@Body() dto: TopicDto, @Req() req: Request) { return this.esg.createTopic(dto, actor(req)); }
  @Post('topics/template/vistec') vistecTopics(@Query() q: YearQuery, @Req() req: Request) { return this.esg.createVistecTopics(yearOf(q), actor(req)); }
  @Post('topics/import') @HttpCode(HttpStatus.OK) importTopics(@Body() dto: TopicImportDto, @Query() q: YearQuery, @Req() req: Request) { return this.esg.importTopics(dto.referenceYear ?? yearOf(q), dto.rows, !!dto.dryRun, actor(req)); }
  @Put('topics/:id') updateTopic(@Param('id', ParseUUIDPipe) id: string, @Body() dto: TopicDto, @Req() req: Request) { return this.esg.updateTopic(id, dto, actor(req)); }
  @Delete('topics/:id') removeTopic(@Param('id', ParseUUIDPipe) id: string, @Req() req: Request) { return this.esg.removeTopic(id, actor(req)); }
  @Get('topics/:id/detail') topicDetail(@Param('id', ParseUUIDPipe) id: string, @Query() q: YearQuery) { return this.esg.topicDetail(id, yearOf(q)); }

  @Get('surveys') surveys(@Query() q: YearQuery) { return this.esg.surveys(q.year ? Number(q.year) : undefined); }
  @Post('surveys/template/vistec') @HttpCode(HttpStatus.CREATED) vistecTemplate(@Query() q: YearQuery, @Req() req: Request) { return this.esg.createVistecTemplate(yearOf(q), actor(req)); }
  @Post('surveys/import') importQuestions(@Body() dto: QuestionImportDto, @Req() req: Request) { return this.esg.importQuestions(dto, actor(req)); }
  @Get('surveys/:id/questions') surveyQuestions(@Param('id', ParseUUIDPipe) id: string) { return this.esg.surveyQuestions(id); }
  @Post('surveys/:id/questions/relink') @HttpCode(HttpStatus.OK) relink(@Param('id', ParseUUIDPipe) id: string, @Req() req: Request) { return this.esg.relinkSurvey(id, actor(req)); }
  @Post('surveys/:id/questions/validate-links') @HttpCode(HttpStatus.OK) validateLinks(@Param('id', ParseUUIDPipe) id: string, @Body() dto: ValidateLinksDto, @Req() req: Request) { return this.esg.validateLinks(id, dto.questionIds, actor(req)); }
  @Patch('questions/:id/links') updateLinks(@Param('id', ParseUUIDPipe) id: string, @Body() dto: QuestionLinkDto, @Req() req: Request) { return this.esg.updateQuestionLinks(id, dto, actor(req)); }
  @Get('surveys/:id') survey(@Param('id', ParseUUIDPipe) id: string) { return this.esg.survey(id); }
  @Post('surveys') createSurvey(@Body() dto: SurveyDto, @Req() req: Request) { return this.esg.createSurvey(dto, actor(req)); }
  @Put('surveys/:id') updateSurvey(@Param('id', ParseUUIDPipe) id: string, @Body() dto: SurveyDto, @Req() req: Request) { return this.esg.updateSurvey(id, dto, actor(req)); }
  @Post('surveys/:id/duplicate') duplicate(@Param('id', ParseUUIDPipe) id: string, @Req() req: Request) { return this.esg.duplicateSurvey(id, actor(req)); }
  @Post('surveys/:id/publish') @HttpCode(HttpStatus.OK) publish(@Param('id', ParseUUIDPipe) id: string, @Req() req: Request) { return this.esg.setSurveyStatus(id, 'publish', actor(req)); }
  @Post('surveys/:id/close') @HttpCode(HttpStatus.OK) close(@Param('id', ParseUUIDPipe) id: string, @Req() req: Request) { return this.esg.setSurveyStatus(id, 'close', actor(req)); }
  @Post('surveys/:id/reopen') @HttpCode(HttpStatus.OK) reopen(@Param('id', ParseUUIDPipe) id: string, @Req() req: Request) { return this.esg.setSurveyStatus(id, 'reopen', actor(req)); }
  @Delete('surveys/:id') removeSurvey(@Param('id', ParseUUIDPipe) id: string, @Req() req: Request) { return this.esg.removeSurvey(id, actor(req)); }
  @Get('suggest') suggest(@Query() q: YearQuery) {
    if (!q.groupId) throw new BadRequestException('Informe o público.');
    return this.esg.suggest(q.groupId, yearOf(q));
  }

  @Get('responses') responses(@Query() q: YearQuery) { return this.esg.responses({ surveyId: q.surveyId, year: q.year ? Number(q.year) : undefined }); }
  @Delete('responses/:id') removeResponse(@Param('id', ParseUUIDPipe) id: string, @Req() req: Request) { return this.esg.removeResponse(id, actor(req)); }

  @Get('results') results(@Query() q: YearQuery) { return this.esg.results(yearOf(q), q.surveyId); }
  @Get('report') report(@Query() q: YearQuery) { return this.esg.report(yearOf(q)); }
  @Get('history') history(@Query('limit') limit?: string) { return this.esg.history(Number(limit) || 200); }

  @Get('consultations') consultations(@Query() q: YearQuery) { return this.esg.consultations(yearOf(q)); }
  @Post('consultations') createConsultation(@Body() dto: ConsultationDto, @Req() req: Request) { return this.esg.createConsultation(dto, actor(req)); }
  @Patch('consultations/:id/date') consultationDate(@Param('id', ParseUUIDPipe) id: string, @Body() dto: EvidenceDateDto, @Req() req: Request) { return this.esg.setConsultationDate(id, dto.date, actor(req)); }
  @Delete('consultations/:id') removeConsultation(@Param('id', ParseUUIDPipe) id: string, @Req() req: Request) { return this.esg.removeConsultation(id, actor(req)); }

  /** Anexo de evidência (multipart "file"): PDF ou imagem até 4 MB. */
  @Post('evidence')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: MAX_IMAGE_BYTES } }))
  evidence(@UploadedFile() file?: { buffer: Buffer; mimetype: string }) {
    if (!file) throw new BadRequestException('Envie o arquivo no campo "file".');
    return this.esg.uploadEvidence(file);
  }

  @Get('validations') validations(@Query() q: YearQuery) { return this.esg.validations(yearOf(q)); }
  @Post('validations') createValidation(@Body() dto: ValidationDto, @Req() req: Request) { return this.esg.createValidation(dto, actor(req)); }

  @Get('actions') actions(@Query() q: YearQuery) { return this.esg.actions(yearOf(q)); }
  @Post('actions') createAction(@Body() dto: ActionPlanDto, @Req() req: Request) { return this.esg.createAction(dto, actor(req)); }
  @Get('analysis/status') aiStatus() { return this.esg.aiStatus(); }
  @Post('analysis') @HttpCode(HttpStatus.OK) analysis(@Body() dto: FromPrioritiesDto, @Req() req: Request) { return this.esg.aiAnalysis(dto.referenceYear, actor(req)); }
  @Post('actions/from-priorities') @HttpCode(HttpStatus.OK) fromPriorities(@Body() dto: FromPrioritiesDto, @Req() req: Request) { return this.esg.actionsFromPriorities(dto.referenceYear, actor(req)); }
  @Patch('actions/:id') updateAction(@Param('id', ParseUUIDPipe) id: string, @Body() dto: ActionPlanPatchDto, @Req() req: Request) { return this.esg.updateAction(id, dto, actor(req)); }
  @Delete('actions/:id') removeAction(@Param('id', ParseUUIDPipe) id: string, @Req() req: Request) { return this.esg.removeAction(id, actor(req)); }
}

/** Questionário pelo link público (sem login): só o que o respondente precisa ver, e o envio da resposta. */
@Controller('public/esg')
export class EsgPublicController {
  constructor(private readonly esg: EsgService) {}

  @Get(':token') view(@Param('token') token: string) {
    if (!/^[A-Za-z0-9_-]{10,60}$/.test(token)) throw new BadRequestException('Link inválido.');
    return this.esg.publicView(token);
  }

  @Post(':token')
  @HttpCode(HttpStatus.CREATED)
  submit(@Param('token') token: string, @Body() dto: PublicResponseDto, @Req() req: Request) {
    if (!/^[A-Za-z0-9_-]{10,60}$/.test(token)) throw new BadRequestException('Link inválido.');
    return this.esg.publicSubmit(token, dto, clientIp(req));
  }
}
