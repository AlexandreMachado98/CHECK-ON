import { BadRequestException, ConflictException, ForbiddenException, HttpException, HttpStatus, Injectable, NotFoundException } from '@nestjs/common';
import { ClsService } from 'nestjs-cls';
import { createHash, randomBytes, randomInt } from 'crypto';
import { PrismaService } from '../prisma/prisma.service';
import { RateLimiter } from '../common/rate-limit';
import { AiAnalyst } from '../ai/ai-analyst';
import { stripIds } from '../ai/strip-ids';
import { StorageService } from '../storage/storage.service';
import {
  ACTION_STATUSES, EVIDENCE_KINDS, MIN_GROUP, PRIORITIES, ROLES, distribution, isAbstention, isAgree, isPartial, isYes, plain, ppDiff, questionProblems, rate, roleMap, signature, withPreferNot,
  type Distribution, type Rate, type Role,
} from './census-rules';
import { VISTEC_2027_QUESTIONS, VISTEC_2027_TITLE, VISTEC_2027_YEAR } from './vistec-2027';
import type { CensusActionDto, CensusActionPatchDto, CensusDto, CensusEvidenceDto, CensusPatchDto, CensusValidationDto, DpoDto, PublicCensusDto } from './census.dto';
import { nOf } from '../common/plural';

type Actor = { id: string };
// Alto o bastante para muita gente respondendo pela mesma rede da empresa (mesmo IP); o reenvio é barrado por navegador.
const PUBLIC_IP_MAX = 200;
const PUBLIC_IP_WINDOW_MS = 60 * 60 * 1000;
const dayDate = (d?: string | null) => (d ? new Date(`${d}T00:00:00Z`) : null);
const clean = (s?: string | null, max = 2000) => (typeof s === 'string' ? s.trim().slice(0, max) || null : null);
/** Dia de hoje no Brasil (a resposta guarda só o dia, nunca o horário). */
const todayBr = () => new Date(new Date(Date.now() - 3 * 3600_000).toISOString().slice(0, 10) + 'T00:00:00Z');

export const DEFAULT_PRIVACY_NOTICE =
  'Este censo é voluntário e anônimo. Não pedimos nome, CPF, matrícula, telefone ou e-mail, e as respostas não são ligadas ao seu cadastro nem ao seu aparelho. ' +
  'Algumas perguntas tratam de dados pessoais sensíveis (como cor ou raça, deficiência e identidade de gênero): todas são opcionais e você pode escolher "Prefiro não responder". ' +
  'Os resultados são usados somente de forma consolidada, sem mostrar grupos pequenos, para planejar ações de diversidade e inclusão.';

/** O consolidado guardado não leva os comentários livres (descartados junto com as respostas). */
const stripTexts = (r: CensusResults): CensusResults => ({ ...r, questions: r.questions.map((q) => ({ ...q, texts: null })) });

type QuestionRow = { id: string; externalId: string; section: string; order: number; text: string; type: string; options: string[]; required: boolean; indicator: string | null };

/**
 * Censo de Diversidade e Inclusão: aplicações anônimas (link público), indicadores consolidados com supressão de grupos
 * pequenos, histórico comparável, evidências, validação, planos de ação e ligação com a matriz ESG. Isolado por empresa.
 */
/** Respostas da aplicação: depois de descartar as individuais, vale o total guardado no consolidado. */
function answered(count: number, snapshot: unknown): number {
  const kept = (snapshot as { responses?: unknown } | null)?.responses;
  return count || (typeof kept === 'number' ? kept : 0);
}

@Injectable()
export class CensusService {
  private readonly ipLimiter: RateLimiter;

  constructor(
    private readonly prisma: PrismaService,
    private readonly cls: ClsService,
    private readonly storage: StorageService,
    private readonly ai: AiAnalyst,
  ) {
    this.ipLimiter = new RateLimiter(prisma as never, PUBLIC_IP_MAX, PUBLIC_IP_WINDOW_MS);
  }

  private tenant(): string {
    const id = this.cls.get<string>('tenantId');
    if (!id) throw new ForbiddenException('Contexto de empresa ausente.');
    return id;
  }

  private async actorName(actor: Actor) {
    return (await this.prisma.user.findFirst({ where: { id: actor.id }, select: { name: true } }))?.name ?? null;
  }

  private async log(actor: Actor, entity: string, entityId: string | null, action: string, detail?: string) {
    await this.prisma.diAuditLog.create({ data: { entity, entityId, action, detail: detail?.slice(0, 2000) ?? null, actorName: await this.actorName(actor) } as never });
  }

  // ── Logo da empresa ────────────────────────────────────────────────────────

  async logo() {
    const t = await this.prisma.tenant.findFirst({ where: { id: this.tenant() }, select: { name: true, logoUrl: true } });
    return { companyName: t?.name ?? '', logoUrl: t?.logoUrl ?? null };
  }

  async setLogo(file: { buffer: Buffer; mimetype: string } | undefined, actor: Actor) {
    if (!file?.buffer?.length) throw new BadRequestException('Envie a imagem da logo.');
    if (!/^image\/(png|jpeg|webp)$/.test(file.mimetype)) throw new BadRequestException('A logo precisa ser PNG, JPG ou WEBP.');
    const tenantId = this.tenant();
    const url = await this.storage.uploadEsgEvidence(file.buffer, file.mimetype, tenantId);
    await this.prisma.tenant.update({ where: { id: tenantId }, data: { logoUrl: url } });
    await this.log(actor, 'Logo', null, 'ALTERAR', 'Logo da empresa enviada');
    return this.logo();
  }

  // ── Aplicações (questionários) ─────────────────────────────────────────────

  async censuses(filter: { year?: number; unit?: string }) {
    await this.purgeExpired();
    const rows = await this.prisma.diCensus.findMany({
      where: { ...(filter.year ? { referenceYear: filter.year } : {}), ...(filter.unit ? { unitName: filter.unit } : {}) },
      orderBy: [{ referenceYear: 'desc' }, { createdAt: 'desc' }],
      include: { _count: { select: { responses: true, questions: true } } },
    });
    return rows.map(({ _count, resultsSnapshot, ...c }) => ({ ...c, responses: answered(_count.responses, resultsSnapshot), questions: _count.questions, dpoValid: this.dpoValid(c) }));
  }

  async census(id: string) {
    const c = await this.prisma.diCensus.findFirst({ where: { id }, include: { questions: { orderBy: [{ order: 'asc' }, { externalId: 'asc' }] }, versions: { orderBy: { version: 'desc' }, select: { version: true, createdAt: true } }, _count: { select: { responses: true } } } });
    if (!c) throw new NotFoundException('Censo não encontrado.');
    const { _count, resultsSnapshot, ...rest } = c;
    return { ...rest, responses: answered(_count.responses, resultsSnapshot), dpoValid: this.dpoValid(c), defaultPrivacyNotice: DEFAULT_PRIVACY_NOTICE };
  }

  private dpoValid(c: { dpoApprovedAt: Date | null; dpoApprovedVersion: number | null; version: number }) {
    return !!c.dpoApprovedAt && c.dpoApprovedVersion === c.version;
  }

  private generalData(dto: CensusPatchDto) {
    const startsAt = dayDate(dto.startsAt);
    const endsAt = dto.endsAt ? new Date(`${dto.endsAt}T23:59:59-03:00`) : null;
    if (startsAt && endsAt && endsAt < startsAt) throw new BadRequestException('O encerramento precisa ser depois do início.');
    return {
      title: dto.title.trim(),
      description: clean(dto.description, 5000),
      referenceYear: dto.referenceYear,
      unitName: clean(dto.unitName, 150),
      startsAt,
      endsAt,
      eligibleCount: dto.eligibleCount ?? null,
      privacyNotice: clean(dto.privacyNotice, 5000),
      minGroupSize: Math.max(MIN_GROUP, dto.minGroupSize ?? MIN_GROUP),
      retentionMonths: dto.retentionMonths ?? null,
    };
  }

  private questionData(dto: CensusDto) {
    const questions = dto.questions.map((q) => ({
      externalId: q.externalId.trim(), section: q.section.trim() || 'Geral', order: q.order, text: q.text.trim(), type: q.type,
      // Toda pergunta de escolha tem "Prefiro não responder": participação voluntária, nada é forçado.
      options: withPreferNot(q.type, q.options), required: q.type === 'TEXTO' ? false : q.required, indicator: clean(q.indicator, 120),
    }));
    const problems = questionProblems(questions);
    if (problems.length) throw new BadRequestException(problems.slice(0, 8).join(' '));
    return questions;
  }

  /** Cria (CSV ou manual) ou substitui as perguntas de um rascunho sem respostas (com confirmação). */
  async saveCensus(dto: CensusDto, actor: Actor) {
    const tenantId = this.tenant();
    const questions = this.questionData(dto);
    const general = this.generalData(dto);
    const name = await this.actorName(actor);
    if (!dto.censusId) {
      const same = await this.prisma.diCensus.findFirst({ where: { referenceYear: dto.referenceYear, title: { equals: general.title, mode: 'insensitive' } }, select: { title: true } });
      if (same) throw new ConflictException(`Já existe o censo "${same.title}" em ${dto.referenceYear}. Atualize o rascunho existente ou mude o título.`);
      const c = await this.prisma.diCensus.create({
        data: { ...general, publicToken: randomBytes(18).toString('base64url'), createdByName: name, questions: { create: questions.map((q) => ({ ...q, tenantId })) } } as never,
        select: { id: true, title: true },
      });
      await this.log(actor, 'Censo', c.id, dto.source === 'csv' ? 'IMPORTAR' : 'CRIAR', `${c.title}: ${questions.length} perguntas`);
      return { id: c.id, questions: questions.length, created: true };
    }
    const current = await this.census(dto.censusId);
    if (current.status !== 'DRAFT') throw new BadRequestException('Só o rascunho tem perguntas editáveis. Para mudar um censo aplicado, duplique-o.');
    if (current.responses > 0) throw new BadRequestException('Este censo já tem respostas: duplique-o para mudar as perguntas.');
    if (!dto.confirmReplace) throw new ConflictException('Confirme a substituição das perguntas do rascunho.');
    // Já publicado antes (versão guardada): a nova lista de perguntas é outra versão e volta para a validação do DPO.
    const published = current.versions.some((v) => v.version === current.version);
    const version = published ? current.version + 1 : current.version;
    await this.prisma.$transaction(async (tx) => {
      await tx.diQuestion.deleteMany({ where: { censusId: current.id } });
      await tx.diQuestion.createMany({ data: questions.map((q) => ({ ...q, tenantId, censusId: current.id })) as never });
      await tx.diCensus.update({ where: { id: current.id }, data: { ...general, version, dpoApprovedAt: null, dpoApprovedVersion: null } });
    });
    await this.log(actor, 'Censo', current.id, 'ALTERAR PERGUNTAS', `${general.title}: ${questions.length} perguntas${published ? ` (versão ${version})` : ''}; validação do DPO refeita`);
    return { id: current.id, questions: questions.length, created: false };
  }

  /** Modelo inicial (CSV da VISTEC, textos preservados): cria o rascunho para revisão, sem publicar. */
  async createVistecTemplate(actor: Actor) {
    return this.saveCensus({ title: VISTEC_2027_TITLE, referenceYear: VISTEC_2027_YEAR, source: 'csv', questions: VISTEC_2027_QUESTIONS.map((q) => ({ ...q, options: [...q.options] })) } as CensusDto, actor);
  }

  async updateCensus(id: string, dto: CensusPatchDto, actor: Actor) {
    const c = await this.census(id);
    const data = this.generalData(dto);
    const yearChanged = dto.referenceYear !== c.referenceYear;
    if (yearChanged) {
      const same = await this.prisma.diCensus.findFirst({ where: { id: { not: id }, referenceYear: dto.referenceYear, title: { equals: data.title, mode: 'insensitive' } }, select: { title: true } });
      if (same) throw new ConflictException(`Já existe o censo "${same.title}" em ${dto.referenceYear}. Mude o título ou escolha outro ano.`);
    }
    // Mudança nas regras de privacidade exige nova validação do DPO.
    const privacyChanged = (data.privacyNotice ?? null) !== (c.privacyNotice ?? null) || data.minGroupSize !== c.minGroupSize || (data.retentionMonths ?? null) !== (c.retentionMonths ?? null);
    const reset = privacyChanged && c.status === 'DRAFT' ? { dpoApprovedAt: null, dpoApprovedVersion: null } : {};
    if (privacyChanged && c.status !== 'DRAFT' && data.minGroupSize < c.minGroupSize) throw new BadRequestException('Depois de publicado, o grupo mínimo só pode aumentar.');
    // Mudar o ano leva junto os planos de ação, as evidências e o consolidado guardado deste censo.
    const stored = yearChanged ? (await this.prisma.diCensus.findFirst({ where: { id }, select: { resultsSnapshot: true } }))?.resultsSnapshot : null;
    const snap = stored ? { resultsSnapshot: { ...(stored as object), referenceYear: dto.referenceYear } as never } : {};
    await this.prisma.$transaction([
      this.prisma.diCensus.update({ where: { id }, data: { ...data, ...reset, ...snap } }),
      ...(yearChanged ? [
        this.prisma.diActionPlan.updateMany({ where: { censusId: id }, data: { referenceYear: dto.referenceYear } }),
        this.prisma.diEvidence.updateMany({ where: { censusId: id }, data: { referenceYear: dto.referenceYear } }),
      ] : []),
    ]);
    await this.log(actor, 'Censo', id, 'ALTERAR', `${data.title}${yearChanged ? ` (ano ${c.referenceYear} → ${dto.referenceYear}, com planos e evidências)` : ''}${privacyChanged ? ' (regras de privacidade alteradas)' : ''}`);
    return this.census(id);
  }

  async duplicate(id: string, actor: Actor) {
    const c = await this.census(id);
    const title = `${c.title} (cópia)`.slice(0, 200);
    const copy = await this.prisma.diCensus.create({
      data: {
        title, description: c.description, referenceYear: c.referenceYear, unitName: c.unitName, startsAt: c.startsAt, endsAt: c.endsAt, eligibleCount: c.eligibleCount,
        privacyNotice: c.privacyNotice, minGroupSize: c.minGroupSize, retentionMonths: c.retentionMonths, publicToken: randomBytes(18).toString('base64url'), createdByName: await this.actorName(actor),
        questions: { create: c.questions.map((q) => ({ tenantId: c.tenantId, externalId: q.externalId, section: q.section, order: q.order, text: q.text, type: q.type, options: q.options, required: q.required, indicator: q.indicator })) },
      } as never,
      select: { id: true },
    });
    await this.log(actor, 'Censo', copy.id, 'DUPLICAR', `${c.title} → ${title}`);
    return this.census(copy.id);
  }

  async dpoApprove(id: string, dto: DpoDto, actor: Actor) {
    const c = await this.census(id);
    if (c.status !== 'DRAFT') throw new BadRequestException('A validação do DPO é feita no rascunho, antes de publicar.');
    if (!c.questions.length) throw new BadRequestException('Cadastre as perguntas antes da validação.');
    await this.prisma.diCensus.update({ where: { id }, data: { dpoName: dto.name.trim(), dpoRole: clean(dto.role, 150), dpoNotes: clean(dto.notes, 3000), dpoApprovedAt: new Date(), dpoApprovedVersion: c.version } });
    await this.log(actor, 'Censo', id, 'VALIDAÇÃO DPO', `${dto.name.trim()} validou o tratamento dos dados (versão ${c.version})`);
    return this.census(id);
  }

  async setStatus(id: string, action: 'publish' | 'close' | 'reopen', actor: Actor) {
    const c = await this.census(id);
    if (action === 'publish') {
      if (c.status !== 'DRAFT') throw new BadRequestException('Só um rascunho pode ser publicado.');
      if (!c.questions.length) throw new BadRequestException('O censo não tem perguntas.');
      if (!this.dpoValid(c)) throw new BadRequestException('Antes de publicar, registre a validação do encarregado de dados (DPO) para esta versão.');
    }
    if (action === 'close' && c.status !== 'PUBLISHED') throw new BadRequestException('Só um censo publicado pode ser encerrado.');
    if (action === 'reopen') {
      if (c.status !== 'CLOSED') throw new BadRequestException('Só um censo encerrado pode ser reaberto.');
      if (c.responsesPurgedAt) throw new BadRequestException('As respostas deste censo já foram descartadas: duplique para uma nova aplicação.');
    }
    if (action !== 'close' && c.endsAt && c.endsAt < new Date()) throw new BadRequestException('O prazo de encerramento já passou: altere o prazo antes.');
    const next = action === 'close' ? 'CLOSED' : 'PUBLISHED';
    const snapshot = action === 'close' ? stripTexts(await this.results(id)) : null;
    await this.prisma.$transaction(async (tx) => {
      if (action === 'publish') {
        await tx.diCensusVersion.upsert({
          where: { censusId_version: { censusId: id, version: c.version } },
          create: { censusId: id, version: c.version, snapshot: { title: c.title, questions: c.questions.map(({ id: _i, tenantId: _t, censusId: _c, createdAt: _a, updatedAt: _u, ...q }) => q) } as never },
          update: {},
        });
      }
      await tx.diCensus.update({
        where: { id },
        data: { status: next, ...(next === 'PUBLISHED' ? { publishedAt: c.publishedAt ?? new Date(), closedAt: null } : { closedAt: new Date(), resultsSnapshot: snapshot as never }) },
      });
    });
    await this.log(actor, 'Censo', id, action === 'publish' ? 'PUBLICAR' : action === 'close' ? 'ENCERRAR' : 'REABRIR', c.title);
    // Ao encerrar, o sistema já propõe os planos de ação (rascunhos, para a gestão aprovar).
    const suggestions = action === 'close' ? await this.suggestActions(id, actor).catch(() => ({ created: 0 })) : null;
    return { ...(await this.census(id)), suggestionsCreated: suggestions?.created ?? 0 };
  }

  async remove(id: string, actor: Actor) {
    const c = await this.census(id);
    // Planos e evidências continuam (podem comprovar ações já feitas), só perdem o vínculo com a aplicação excluída.
    await this.prisma.$transaction([
      this.prisma.diActionPlan.updateMany({ where: { censusId: id }, data: { censusId: null } }),
      this.prisma.diEvidence.updateMany({ where: { censusId: id }, data: { censusId: null } }),
      this.prisma.diCensus.delete({ where: { id } }),
    ]);
    await this.log(actor, 'Censo', id, 'EXCLUIR', `${c.title} (${c.responses} respostas)`);
    return { ok: true };
  }

  /** Descarta as respostas individuais (guarda o consolidado com supressão). Só com o censo encerrado. */
  async purge(id: string, actor: Actor | null) {
    const c = await this.prisma.diCensus.findFirst({ where: { id } });
    if (!c) throw new NotFoundException('Censo não encontrado.');
    if (c.status !== 'CLOSED') throw new BadRequestException('Encerre o censo antes de descartar as respostas.');
    if (c.responsesPurgedAt) return { ok: true };
    const snapshot = stripTexts(await this.results(id));
    await this.prisma.$transaction(async (tx) => {
      await tx.diResponse.deleteMany({ where: { censusId: id } });
      await tx.diParticipation.deleteMany({ where: { censusId: id } });
      await tx.diCensus.update({ where: { id }, data: { resultsSnapshot: snapshot as never, responsesPurgedAt: new Date() } });
    });
    if (actor) await this.log(actor, 'Censo', id, 'DESCARTAR RESPOSTAS', `${c.title}: consolidado guardado, respostas individuais excluídas`);
    else await this.prisma.diAuditLog.create({ data: { tenantId: c.tenantId, entity: 'Censo', entityId: id, action: 'DESCARTE POR RETENÇÃO', detail: c.title, actorName: 'Sistema' } as never });
    return { ok: true };
  }

  /** Retenção: censos encerrados cujo prazo venceu têm as respostas individuais descartadas (verificado ao abrir o módulo). */
  private async purgeExpired() {
    const due = await this.prisma.diCensus.findMany({ where: { status: 'CLOSED', responsesPurgedAt: null, retentionMonths: { not: null }, closedAt: { not: null } }, select: { id: true, closedAt: true, retentionMonths: true } });
    const now = new Date();
    for (const c of due) {
      const limit = new Date(c.closedAt!);
      limit.setUTCMonth(limit.getUTCMonth() + c.retentionMonths!);
      if (limit <= now) await this.purge(c.id, null);
    }
  }

  async saveValidation(id: string, dto: CensusValidationDto, actor: Actor) {
    const c = await this.census(id);
    await this.prisma.diCensus.update({
      where: { id },
      data: { analystName: clean(dto.analystName, 150), analysisSummary: clean(dto.analysisSummary, 5000), validatedByName: dto.validatedByName.trim(), validationRole: clean(dto.validationRole, 150), validationDecision: dto.validationDecision.trim(), validatedAt: new Date() },
    });
    await this.log(actor, 'Censo', id, 'VALIDAÇÃO DA GESTÃO', `${c.title}: ${dto.validatedByName.trim()}`);
    return this.census(id);
  }

  // ── Página pública (anônima) ───────────────────────────────────────────────

  private async publicCensus(token: string) {
    const c = await this.prisma.diCensus.findUnique({ where: { publicToken: token }, include: { tenant: { select: { name: true, isActive: true, logoUrl: true } } } });
    if (!c || !c.tenant.isActive) throw new NotFoundException('Censo não encontrado.');
    return c;
  }

  private openProblem(c: { status: string; startsAt: Date | null; endsAt: Date | null }, now = new Date()) {
    if (c.status === 'DRAFT') return 'Este censo ainda não foi publicado.';
    if (c.status === 'CLOSED') return 'Este censo foi encerrado. Obrigado pelo interesse.';
    if (c.startsAt && now < c.startsAt) return `Este censo abre em ${c.startsAt.toISOString().slice(0, 10).split('-').reverse().join('/')}.`;
    if (c.endsAt && now > c.endsAt) return 'O prazo deste censo terminou. Obrigado pelo interesse.';
    return null;
  }

  async publicView(token: string) {
    const c = await this.publicCensus(token);
    const closed = this.openProblem(c);
    const base = { companyName: c.tenant.name, logoUrl: c.tenant.logoUrl, title: c.title, description: c.description, endsAt: c.endsAt, privacyNotice: c.privacyNotice || DEFAULT_PRIVACY_NOTICE, closed };
    if (closed) return { ...base, questions: [] };
    const rows = await this.prisma.diQuestion.findMany({ where: { tenantId: c.tenantId, censusId: c.id }, orderBy: [{ order: 'asc' }, { externalId: 'asc' }], select: { id: true, externalId: true, indicator: true, section: true, text: true, type: true, options: true, required: true } });
    // A pergunta de área de atuação vira o "grupo" do funcionário, logo após "Qual a sua relação com a empresa?".
    const areaId = roleMap(rows).area?.id;
    const questions = rows.map(({ externalId: _e, indicator: _i, ...q }) => ({ ...q, group: q.id === areaId && q.type === 'UNICA' }));
    return { ...base, questions };
  }

  async publicSubmit(token: string, dto: PublicCensusDto, ip: string | undefined) {
    const key = `censo-ip:${ip ?? 'desconhecido'}`;
    if (await this.ipLimiter.isBlocked(key)) throw new HttpException('Muitos envios a partir desta rede. Tente de novo mais tarde.', HttpStatus.TOO_MANY_REQUESTS);
    await this.ipLimiter.hit(key);
    if (dto.website?.trim()) return { ok: true };
    const c = await this.publicCensus(token);
    const closed = this.openProblem(c);
    if (closed) throw new BadRequestException(closed);
    const questions = await this.prisma.diQuestion.findMany({ where: { tenantId: c.tenantId, censusId: c.id } });
    const byId = new Map(questions.map((q) => [q.id, q]));
    if (dto.answers.some((a) => !byId.has(a.questionId))) throw new BadRequestException('Alguma pergunta não faz parte deste censo.');
    if (new Set(dto.answers.map((a) => a.questionId)).size !== dto.answers.length) throw new BadRequestException('Uma pergunta foi respondida duas vezes.');
    const rows = dto.answers.map((a) => {
      const q = byId.get(a.questionId)!;
      const values = [...new Set(a.values.map((v) => v.trim()).filter(Boolean))];
      if (q.type === 'TEXTO') return { q, values: [] as string[], text: clean(a.text, 1000) };
      const allowed = new Set(q.options.map(plain));
      if (values.some((v) => !allowed.has(plain(v)))) throw new BadRequestException('Escolha uma das alternativas apresentadas.');
      if (q.type === 'UNICA' && values.length > 1) throw new BadRequestException('Escolha só uma alternativa nas perguntas de resposta única.');
      // Múltipla escolha com alternativas e "Prefiro não responder" juntas: valem as alternativas.
      const chosen = values.length > 1 ? values.filter((v) => !isAbstention(v)) : values;
      return { q, values: chosen.map((v) => q.options.find((o) => plain(o) === plain(v))!), text: null };
    });
    const answered = new Set(rows.filter((r) => r.values.length || r.text).map((r) => r.q.id));
    const missing = questions.filter((q) => q.required && !answered.has(q.id));
    if (missing.length) throw new BadRequestException('Responda as perguntas marcadas (vale "Prefiro não responder").');
    if (!answered.size) throw new BadRequestException('Responda pelo menos uma pergunta.');
    // Barreira de reenvio: hash do navegador numa tabela à parte, sem ligação com a resposta e sem horário.
    const hash = createHash('sha256').update(`${c.id}:${dto.deviceId}`).digest('hex');
    try {
      await this.prisma.$transaction(async (tx) => {
        await tx.diParticipation.create({ data: { tenantId: c.tenantId, censusId: c.id, hash } });
        await tx.diResponse.create({
          data: {
            tenantId: c.tenantId, censusId: c.id, censusVersion: c.version, submittedOn: todayBr(),
            answers: { create: rows.filter((r) => r.values.length || r.text).map((r) => ({ tenantId: c.tenantId, questionId: r.q.id, values: r.values, text: r.text })) },
          },
        });
      });
    } catch (e) {
      if ((e as { code?: string }).code === 'P2002') throw new ConflictException('Este navegador já enviou resposta para este censo. Obrigado!');
      throw e;
    }
    return { ok: true };
  }

  // ── Resultados (sempre consolidados) ───────────────────────────────────────

  /** Consolidado do censo (ou o guardado, quando as respostas individuais já foram descartadas). */
  async results(id: string): Promise<CensusResults> {
    const c = await this.prisma.diCensus.findFirst({ where: { id }, include: { questions: { orderBy: [{ order: 'asc' }, { externalId: 'asc' }] } } });
    if (!c) throw new NotFoundException('Censo não encontrado.');
    if (c.responsesPurgedAt && c.resultsSnapshot) return { ...(c.resultsSnapshot as unknown as CensusResults), fromSnapshot: true };
    const k = Math.max(MIN_GROUP, c.minGroupSize);
    const [responses, answers] = await Promise.all([
      this.prisma.diResponse.findMany({ where: { censusId: id }, select: { id: true } }),
      this.prisma.diAnswer.findMany({ where: { response: { censusId: id } }, select: { responseId: true, questionId: true, values: true, text: true } }),
    ]);
    const byQuestion = new Map<string, Map<string, { values: string[]; text: string | null }>>();
    for (const a of answers) {
      if (!byQuestion.has(a.questionId)) byQuestion.set(a.questionId, new Map());
      byQuestion.get(a.questionId)!.set(a.responseId, { values: a.values, text: a.text });
    }
    const rowsOf = (q: QuestionRow | undefined, only?: Set<string>) => (q ? responses.filter((r) => !only || only.has(r.id)).map((r) => byQuestion.get(q.id)?.get(r.id)?.values ?? []) : []);
    const questions = c.questions.map((q) => {
      if (q.type === 'TEXTO') {
        const texts = [...(byQuestion.get(q.id)?.values() ?? [])].map((a) => a.text).filter((t): t is string => !!t);
        // Comentários só aparecem com grupo mínimo de respostas, sem data e em ordem aleatória.
        const shown = responses.length >= k ? texts.map((t) => ({ t, r: randomInt(1_000_000) })).sort((a, b) => a.r - b.r).map((x) => x.t) : null;
        return { id: q.id, externalId: q.externalId, section: q.section, text: q.text, type: q.type, indicator: q.indicator, comments: texts.length, texts: shown, dist: null };
      }
      return { id: q.id, externalId: q.externalId, section: q.section, text: q.text, type: q.type, indicator: q.indicator, comments: 0, texts: null, dist: distribution(rowsOf(q), q.options, q.type === 'MULTIPLA', k) };
    });
    const roles = roleMap(c.questions);
    const r = (role: Role, match: (v: string) => boolean) => (roles[role] && roles[role]!.type !== 'TEXTO' ? rate(rowsOf(roles[role]), match, k) : null);
    const dist = (role: Role) => questions.find((q) => q.id === roles[role]?.id)?.dist ?? null;
    const leadersIds = roles.leadership ? new Set(responses.filter((x) => (byQuestion.get(roles.leadership!.id)?.get(x.id)?.values ?? []).some(isYes)).map((x) => x.id)) : null;
    const leaderDist = (role: Role) => (leadersIds && roles[role] && roles[role]!.type !== 'TEXTO' ? distribution(rowsOf(roles[role], leadersIds), roles[role]!.options, roles[role]!.type === 'MULTIPLA', k) : null);
    const total = responses.length;
    return {
      censusId: c.id, title: c.title, referenceYear: c.referenceYear, unitName: c.unitName, k, generatedAt: new Date().toISOString(), fromSnapshot: false,
      responses: total, eligible: c.eligibleCount, insufficient: total < k,
      participation: { responses: total, eligible: c.eligibleCount, pct: c.eligibleCount ? Math.round((total / c.eligibleCount) * 1000) / 10 : null, kind: 'ESTIMADA' as const, note: 'Link público sem participação única verificável: respostas válidas ÷ elegíveis (estimativa).' },
      indicators: {
        inclusion: r('inclusion', isAgree), equality: r('equality', isAgree), discrimination: r('discrimination', isYes),
        channels: r('channels', isYes), channelsPartial: r('channels', isPartial), pcd: r('pcd', isYes),
      },
      diversity: { gender: dist('gender'), age: dist('age'), race: dist('race'), pcd: dist('pcd'), education: dist('education'), area: dist('area'), leadership: dist('leadership') },
      leadership: leadersIds ? { leaders: leadersIds.size >= k ? leadersIds.size : null, gender: leaderDist('gender'), race: leaderDist('race'), pcd: leaderDist('pcd') } : null,
      suggestions: dist('suggestions'),
      roles: Object.fromEntries(Object.entries(roles).map(([role, q]) => [role, { externalId: q!.externalId, signature: signature(q) }])),
      questions,
    };
  }

  /** Histórico: indicadores por aplicação, comparando só quando a pergunta (texto e alternativas) é a mesma. */
  async history(filter: { unit?: string }) {
    await this.purgeExpired();
    const list = await this.prisma.diCensus.findMany({ where: { status: { not: 'DRAFT' }, ...(filter.unit ? { unitName: filter.unit } : {}) }, orderBy: [{ referenceYear: 'asc' }, { publishedAt: 'asc' }], select: { id: true } });
    const all = await Promise.all(list.map((c) => this.results(c.id)));
    const metric = (key: string, role: Role | null, value: (r: CensusResults) => number | null) => {
      let prev: { sig: string | null; value: number | null } | null = null;
      return all.map((r) => {
        const sig = role ? r.roles[role]?.signature ?? null : 'participacao';
        const v = value(r);
        const comparable = !!prev && sig != null && prev.sig === sig;
        const point = { censusId: r.censusId, title: r.title, year: r.referenceYear, unit: r.unitName, value: v, comparable, diffPP: comparable ? ppDiff(v, prev!.value) : null, note: prev && !comparable ? 'Pergunta ou metodologia diferente: não comparada.' : null };
        prev = { sig, value: v };
        return { key, ...point };
      });
    };
    const shareOf = (d: Distribution | null, label: (l: string) => boolean) => d?.items.find((i) => label(i.label))?.pct ?? null;
    const optionSeries = (role: 'gender' | 'race') => {
      const labels = [...new Set(all.flatMap((r) => r.diversity[role]?.items.map((i) => i.label) ?? []))];
      return labels.map((label) => ({ label, points: metric(`${role}:${label}`, role, (r) => shareOf(r.diversity[role], (l) => plain(l) === plain(label))) }));
    };
    return {
      applications: all.map((r) => ({ censusId: r.censusId, title: r.title, year: r.referenceYear, unit: r.unitName, responses: r.responses, eligible: r.eligible, k: r.k })),
      participation: metric('participation', null, (r) => r.participation.pct),
      inclusion: metric('inclusion', 'inclusion', (r) => r.indicators.inclusion?.pct ?? null),
      equality: metric('equality', 'equality', (r) => r.indicators.equality?.pct ?? null),
      discrimination: metric('discrimination', 'discrimination', (r) => r.indicators.discrimination?.pct ?? null),
      channels: metric('channels', 'channels', (r) => r.indicators.channels?.pct ?? null),
      pcd: metric('pcd', 'pcd', (r) => r.indicators.pcd?.pct ?? null),
      gender: optionSeries('gender'),
      race: optionSeries('race'),
    };
  }

  // ── Evidências ─────────────────────────────────────────────────────────────

  async evidences(year?: number) {
    return this.prisma.diEvidence.findMany({ where: year ? { referenceYear: year } : {}, orderBy: { date: 'desc' } });
  }

  async uploadEvidence(file: { buffer: Buffer; mimetype: string } | undefined) {
    if (!file?.buffer?.length) throw new BadRequestException('Envie um arquivo.');
    return { url: await this.storage.uploadEsgEvidence(file.buffer, file.mimetype, this.tenant()) };
  }

  private attachments(urls: string[] | undefined) {
    const tenantId = this.tenant();
    const out = (urls ?? []).map((u) => this.storage.canonicalUrl(u));
    if (out.some((u) => !u.includes(`/esg-evidence/${tenantId}/`))) throw new BadRequestException('Anexe os arquivos pelo botão de envio.');
    return out;
  }

  async createEvidence(dto: CensusEvidenceDto, actor: Actor) {
    if (dto.censusId) await this.census(dto.censusId);
    const e = await this.prisma.diEvidence.create({
      data: { censusId: dto.censusId ?? null, referenceYear: dto.referenceYear, kind: dto.kind, title: dto.title.trim(), description: clean(dto.description, 3000), date: dayDate(dto.date)!, attachmentUrls: this.attachments(dto.attachmentUrls), createdByName: await this.actorName(actor) } as never,
    });
    await this.log(actor, 'Evidência', e.id, 'CRIAR', `${EVIDENCE_KINDS[e.kind as keyof typeof EVIDENCE_KINDS] ?? e.kind}: ${e.title}`);
    return e;
  }

  async setEvidenceDate(id: string, date: string, actor: Actor) {
    const e = await this.prisma.diEvidence.findFirst({ where: { id } });
    if (!e) throw new NotFoundException('Evidência não encontrada.');
    const d = dayDate(date)!;
    await this.prisma.diEvidence.update({ where: { id }, data: { date: d } });
    await this.log(actor, 'Evidência', id, 'ALTERAR DATA', `${e.title}: ${e.date.toISOString().slice(0, 10)} → ${date}`);
    return { ok: true };
  }

  async removeEvidence(id: string, actor: Actor) {
    const e = await this.prisma.diEvidence.findFirst({ where: { id } });
    if (!e) throw new NotFoundException('Evidência não encontrada.');
    await this.prisma.diEvidence.delete({ where: { id } });
    await this.log(actor, 'Evidência', id, 'EXCLUIR', e.title);
    return { ok: true };
  }

  // ── Planos de ação ─────────────────────────────────────────────────────────

  async actions(year?: number) {
    return this.prisma.diActionPlan.findMany({ where: year ? { referenceYear: year } : {}, orderBy: [{ status: 'asc' }, { dueDate: 'asc' }, { createdAt: 'desc' }] });
  }

  private actionData(dto: CensusActionPatchDto) {
    return {
      indicator: dto.indicator === undefined ? undefined : clean(dto.indicator, 150),
      opportunity: dto.opportunity === undefined ? undefined : clean(dto.opportunity, 1000),
      description: dto.description?.trim(),
      objective: dto.objective === undefined ? undefined : clean(dto.objective, 1000),
      goal: dto.goal === undefined ? undefined : clean(dto.goal, 500),
      owner: dto.owner === undefined ? undefined : clean(dto.owner, 150),
      dueDate: dto.dueDate === undefined ? undefined : dayDate(dto.dueDate),
      priority: dto.priority,
      status: dto.status,
      evidence: dto.evidence === undefined ? undefined : clean(dto.evidence, 3000),
      evidenceUrls: dto.evidenceUrls === undefined ? undefined : this.attachments(dto.evidenceUrls),
      effectiveness: dto.effectiveness === undefined ? undefined : clean(dto.effectiveness, 3000),
    };
  }

  async createAction(dto: CensusActionDto, actor: Actor) {
    if (dto.censusId) await this.census(dto.censusId);
    if (dto.status === 'CONCLUIDO' && !clean(dto.evidence) && !(dto.evidenceUrls ?? []).length) throw new BadRequestException('Para concluir, registre a evidência da execução.');
    const a = await this.prisma.diActionPlan.create({ data: { ...this.actionData(dto), censusId: dto.censusId ?? null, referenceYear: dto.referenceYear, status: dto.status ?? 'PLANEJADO', approvedByName: await this.actorName(actor), completedAt: dto.status === 'CONCLUIDO' ? new Date() : null } as never });
    await this.log(actor, 'Plano de ação', a.id, 'CRIAR', a.description.slice(0, 200));
    return a;
  }

  async updateAction(id: string, dto: CensusActionPatchDto, actor: Actor) {
    const a = await this.prisma.diActionPlan.findFirst({ where: { id } });
    if (!a) throw new NotFoundException('Plano não encontrado.');
    if (dto.status === 'CONCLUIDO' && !clean(dto.evidence ?? a.evidence) && !(dto.evidenceUrls ?? a.evidenceUrls).length) throw new BadRequestException('Para concluir, registre a evidência da execução (texto ou anexo).');
    const approving = a.status === 'RASCUNHO' && dto.status && dto.status !== 'RASCUNHO' && dto.status !== 'CANCELADO';
    const data = {
      ...this.actionData(dto),
      ...(approving ? { approvedByName: await this.actorName(actor) } : {}),
      ...(dto.status && dto.status !== a.status ? { completedAt: dto.status === 'CONCLUIDO' ? new Date() : null } : {}),
    };
    const updated = await this.prisma.diActionPlan.update({ where: { id }, data });
    await this.log(actor, 'Plano de ação', id, approving ? 'APROVAR' : 'ALTERAR', `${updated.description.slice(0, 120)} · ${ACTION_STATUSES[updated.status as keyof typeof ACTION_STATUSES] ?? updated.status}`);
    return updated;
  }

  async removeAction(id: string, actor: Actor) {
    const a = await this.prisma.diActionPlan.findFirst({ where: { id } });
    if (!a) throw new NotFoundException('Plano não encontrado.');
    await this.prisma.diActionPlan.delete({ where: { id } });
    await this.log(actor, 'Plano de ação', id, 'EXCLUIR', a.description.slice(0, 200));
    return { ok: true };
  }

  /**
   * Sugestões a partir dos indicadores do censo (só com dados suficientes). Ficam como RASCUNHO até o gestor aprovar;
   * não repete sugestão já existente para o mesmo censo e indicador.
   */
  aiStatus() { return { enabled: this.ai.enabled }; }

  /** Análise por IA do consolidado do censo (já com supressão de grupos pequenos e sem comentários livres). */
  async aiAnalysis(id: string, actor: Actor) {
    const res = await this.results(id);
    if (res.insufficient) throw new BadRequestException(`Só ${nOf(res.responses, 'resposta', 'respostas')}: abaixo do mínimo de ${res.k} para mostrar resultados. Amplie a participação antes da análise.`);
    const plans = await this.prisma.diActionPlan.findMany({ where: { censusId: id }, select: { description: true, status: true } });
    const data = stripIds({
      censo: res.title, ano: res.referenceYear, unidade: res.unitName, menorGrupoExibido: res.k, respostas: res.responses, participacao: res.participation,
      indicadores: res.indicators, diversidade: res.diversity, liderancas: res.leadership, acoesSolicitadas: res.suggestions,
      perguntas: res.questions.filter((q) => q.type !== 'TEXTO').map((q) => ({ codigo: q.externalId, secao: q.section, pergunta: q.text, distribuicao: q.dist })),
    });
    const refs = ['Índice de inclusão', 'Índice de igualdade de oportunidades', 'Relatos de discriminação', 'Conhecimento dos canais de denúncia', 'Lideranças', 'Representatividade de pessoas com deficiência', 'Participação', 'Ações solicitadas pelos participantes', 'Diversidade do quadro'];
    const out = await this.ai.analyze(actor.id, 'Analise o Censo de Diversidade e Inclusão: perfil do quadro, percepção de inclusão e igualdade, relatos de discriminação, canais de denúncia, lideranças e ações pedidas. Aponte riscos, pontos fortes e lacunas de dados, e sugira planos de ação.', data, refs, plans.filter((p) => p.status !== 'CANCELADO').map((p) => p.description));
    const seen = new Set(plans.map((p) => p.description.trim().toLowerCase()));
    const todo = out.suggestions.filter((x) => !seen.has(x.description.trim().toLowerCase()));
    for (const x of todo) {
      await this.prisma.diActionPlan.create({ data: { censusId: id, referenceYear: res.referenceYear, indicator: x.ref ?? (x.indicator.slice(0, 150) || null), opportunity: `Análise por IA: ${x.situation}`.slice(0, 1000), description: x.description, objective: x.objective || null, goal: x.goal || null, priority: x.priority, status: 'RASCUNHO', suggested: true } as never });
    }
    await this.log(actor, 'Plano de ação', null, 'ANÁLISE POR IA', `Análise de ${res.title}: ${nOf(todo.length, 'sugestão', 'sugestões')}`);
    return { summary: out.summary, findings: out.findings, created: todo.length, model: out.model };
  }

  async suggestActions(id: string, actor: Actor) {
    const res = await this.results(id);
    if (res.insufficient) {
      // Dados insuficientes também é uma situação: a sugestão é ampliar a participação.
      const exists = await this.prisma.diActionPlan.count({ where: { censusId: id, indicator: 'Participação', suggested: true } });
      if (!exists) await this.prisma.diActionPlan.create({ data: { censusId: id, referenceYear: res.referenceYear, indicator: 'Participação', opportunity: `Só ${nOf(res.responses, 'resposta', 'respostas')}: abaixo do mínimo de ${res.k} para mostrar resultados.`, description: 'Ampliar a participação no censo (divulgação, prazo maior e apoio para responder)', objective: 'Ter respostas suficientes para resultados consolidados.', goal: `Pelo menos ${res.k} respostas válidas`, priority: 'ALTA', status: 'RASCUNHO', suggested: true } as never });
      await this.log(actor, 'Plano de ação', null, 'SUGERIR', `${exists ? 0 : 1} sugestão (dados insuficientes) em ${res.title}`);
      return { created: exists ? 0 : 1, skipped: exists ? 1 : 0 };
    }
    const i = res.indicators;
    type S = { indicator: string; opportunity: string; description: string; objective: string; goal: string; priority: keyof typeof PRIORITIES };
    const list: S[] = [];
    const v = (x: Rate | null) => (x && !x.insufficient && !x.suppressed ? x.pct : null);
    const add = (cond: boolean, s: S) => { if (cond) list.push(s); };
    const inc = v(i.inclusion), eq = v(i.equality), dis = v(i.discrimination), ch = v(i.channels), part = v(i.channelsPartial), pcd = v(i.pcd);
    // Inclusão e respeito
    add(inc != null && inc < 80, { indicator: 'Índice de inclusão', opportunity: `Percepção de respeito e inclusão em ${inc}%.`, description: 'Campanha de diversidade e inclusão (comunicação interna, rodas de conversa e datas temáticas)', objective: 'Elevar a percepção de respeito e inclusão.', goal: 'Índice de inclusão ≥ 80% no próximo censo', priority: inc != null && inc < 60 ? 'ALTA' : 'MEDIA' });
    add(inc != null && inc >= 80, { indicator: 'Índice de inclusão', opportunity: `Percepção de inclusão em ${inc}% (bom resultado).`, description: 'Manter as práticas de inclusão e reconhecer as equipes com bons resultados', objective: 'Sustentar o bom clima de respeito e inclusão.', goal: 'Manter o índice de inclusão ≥ 80%', priority: 'BAIXA' });
    // Igualdade de oportunidades
    add(eq != null && eq < 80, { indicator: 'Índice de igualdade de oportunidades', opportunity: `Percepção de igualdade de oportunidades em ${eq}%.`, description: 'Revisão dos critérios de promoção, seleção e desenvolvimento com foco em igualdade de oportunidades', objective: 'Ampliar a percepção de igualdade de oportunidades.', goal: 'Índice de igualdade ≥ 80% no próximo censo', priority: eq != null && eq < 60 ? 'ALTA' : 'MEDIA' });
    add(eq != null && eq < 80, { indicator: 'Índice de igualdade de oportunidades', opportunity: `Percepção de igualdade de oportunidades em ${eq}%.`, description: 'Divulgar vagas internas e critérios de promoção de forma transparente', objective: 'Dar transparência às oportunidades de crescimento.', goal: '100% das vagas internas divulgadas com critérios', priority: 'MEDIA' });
    // Discriminação
    add(dis != null && dis > 0, { indicator: 'Relatos de discriminação', opportunity: `${dis}% relataram ter sofrido ou presenciado preconceito ou discriminação (relato, não ocorrência comprovada).`, description: 'Programa de prevenção ao assédio e à discriminação (treinamento obrigatório e orientação sobre como agir)', objective: 'Reduzir situações de preconceito e discriminação.', goal: 'Reduzir o percentual de relatos no próximo censo', priority: dis != null && dis >= 10 ? 'ALTA' : 'MEDIA' });
    add(dis != null && dis >= 10, { indicator: 'Relatos de discriminação', opportunity: `${dis}% de relatos de preconceito ou discriminação.`, description: 'Rodas de escuta com apoio do RH e revisão do fluxo de apuração de denúncias', objective: 'Entender as situações relatadas e garantir apuração.', goal: 'Fluxo de apuração revisado e comunicado', priority: 'ALTA' });
    // Lideranças
    add((inc != null && inc < 80) || (eq != null && eq < 80) || (dis ?? 0) > 0, { indicator: 'Lideranças', opportunity: 'Indicadores de inclusão, igualdade ou discriminação pedem ação das lideranças.', description: 'Treinamento de lideranças em gestão inclusiva e vieses inconscientes', objective: 'Preparar as lideranças para conduzir equipes diversas.', goal: '100% das lideranças treinadas', priority: 'MEDIA' });
    // Canais de denúncia
    add(ch != null && ch < 90, { indicator: 'Conhecimento dos canais de denúncia', opportunity: `${ch}% conhecem os canais de denúncia${part != null ? ` e ${part}% conhecem parcialmente` : ''}.`, description: 'Divulgação dos canais de denúncia (cartazes, DDS e comunicados), reforçando o sigilo e a não retaliação', objective: 'Garantir que todos conheçam os canais de denúncia.', goal: '≥ 90% conhecem os canais no próximo censo', priority: ch != null && ch < 60 ? 'ALTA' : 'MEDIA' });
    add(part != null && part > 0, { indicator: 'Conhecimento parcial dos canais', opportunity: `${part}% conhecem os canais apenas parcialmente.`, description: 'Explicar passo a passo como usar os canais de denúncia (o que acontece depois, prazos e sigilo)', objective: 'Transformar conhecimento parcial em conhecimento completo.', goal: 'Reduzir o conhecimento parcial no próximo censo', priority: 'BAIXA' });
    // Acessibilidade / PcD
    add(!!res.diversity.pcd && !res.diversity.pcd.insufficient, { indicator: 'Representatividade de pessoas com deficiência', opportunity: pcd != null ? `${pcd}% das respostas válidas se declararam pessoa com deficiência.` : 'Representatividade de PcD avaliada (valor oculto por grupo pequeno).', description: 'Diagnóstico de acessibilidade (instalações, veículos e comunicação) e plano de adequação', objective: 'Ampliar a acessibilidade e a inclusão de pessoas com deficiência.', goal: 'Diagnóstico concluído e plano de adequação aprovado', priority: 'BAIXA' });
    // Participação
    const pp = res.participation.pct;
    add(pp != null && pp < 60, { indicator: 'Participação', opportunity: `Participação estimada em ${pp}% dos elegíveis.`, description: 'Reforçar a divulgação do censo (DDS, QR Code nos murais, apoio para quem tem dificuldade com o celular)', objective: 'Ouvir mais colaboradores.', goal: 'Participação ≥ 60% no próximo censo', priority: pp != null && pp < 30 ? 'ALTA' : 'MEDIA' });
    // Ações pedidas pelos participantes
    for (const item of (res.suggestions?.items ?? []).filter((x) => !x.suppressed && (x.count ?? 0) > 0 && !/^nenhum/i.test(x.label)).sort((a, b) => (b.count ?? 0) - (a.count ?? 0)).slice(0, 3)) {
      list.push({ indicator: 'Ações solicitadas pelos participantes', opportunity: `${item.pct}% das respostas válidas pediram: ${item.label}.`, description: item.label, objective: 'Atender às ações de melhoria mais solicitadas.', goal: 'Ação implantada e comunicada aos colaboradores', priority: 'MEDIA' });
    }
    const existing = await this.prisma.diActionPlan.findMany({ where: { censusId: id }, select: { indicator: true, description: true } });
    const seen = new Set(existing.map((e) => `${e.indicator}|${e.description}`));
    const todo = list.filter((s) => !seen.has(`${s.indicator}|${s.description}`));
    for (const sug of todo) await this.prisma.diActionPlan.create({ data: { ...sug, censusId: id, referenceYear: res.referenceYear, status: 'RASCUNHO', suggested: true } as never });
    await this.log(actor, 'Plano de ação', null, 'SUGERIR', `${nOf(todo.length, 'sugestão', 'sugestões')} em rascunho a partir de ${res.title}`);
    return { created: todo.length, skipped: list.length - todo.length };
  }

  // ── Integração com a matriz ESG ────────────────────────────────────────────

  /** Registra o consolidado como evidência de consulta na materialidade (S07, S10, S11). Notas da matriz não mudam. */
  async esgEvidence(id: string, actor: Actor) {
    const res = await this.results(id);
    if (res.insufficient) throw new BadRequestException(`Dados insuficientes: são precisas pelo menos ${res.k} respostas.`);
    const topics = await this.prisma.esgTopic.findMany({ where: { referenceYear: res.referenceYear, code: { in: ['S07', 'S10', 'S11'] } }, select: { code: true, name: true } });
    const f = (x: Rate | null) => (!x || x.insufficient ? 'dados insuficientes' : x.suppressed ? `oculto (grupo com menos de ${res.k} pessoas; ${x.valid} válidas)` : `${x.pct}% (${x.numerator} de ${x.valid} válidas)`);
    const lines = [
      `Resultados consolidados do censo "${res.title}" (${res.responses} respostas; grupos com menos de ${res.k} pessoas ocultos).`,
      `Índice de inclusão: ${f(res.indicators.inclusion)}.`,
      `Igualdade de oportunidades: ${f(res.indicators.equality)}.`,
      `Relatos de discriminação (sofridos ou presenciados): ${f(res.indicators.discrimination)}.`,
      `Conhecimento dos canais de denúncia: ${f(res.indicators.channels)}.`,
      `Temas da matriz relacionados: ${['S07', 'S10', 'S11'].map((c) => { const t = topics.find((x) => x.code === c); return t ? `${c} ${t.name}` : `${c} (não cadastrado em ${res.referenceYear})`; }).join('; ')}.`,
      'O censo contribui como evidência e não substitui a avaliação de dupla materialidade.',
    ];
    const created = await this.prisma.esgConsultation.create({
      data: { method: 'CENSO', title: `Censo de Diversidade e Inclusão — ${res.title}`.slice(0, 200), description: lines.join('\n').slice(0, 3000), date: todayBr(), referenceYear: res.referenceYear, attachmentUrls: [], createdByName: await this.actorName(actor) } as never,
    });
    await this.log(actor, 'Censo', id, 'EVIDÊNCIA ESG', `Consulta registrada na materialidade ${res.referenceYear}`);
    return { consultationId: created.id, topics: topics.map((t) => t.code) };
  }

  // ── Relatório ──────────────────────────────────────────────────────────────

  async report(id: string) {
    const [census, results, history, evidences, actions, logo] = await Promise.all([this.census(id), this.results(id), this.history({}), this.prisma.diEvidence.findMany({ where: { OR: [{ censusId: id }, { censusId: null }] }, orderBy: { date: 'asc' } }), this.prisma.diActionPlan.findMany({ where: { censusId: id }, orderBy: { createdAt: 'asc' } }), this.logo()]);
    const tenant = await this.prisma.tenant.findFirst({ where: { id: census.tenantId }, select: { name: true, cnpj: true } });
    return {
      organization: tenant, logoUrl: logo.logoUrl, census: { ...census, questions: census.questions.map(({ tenantId: _t, ...q }) => q) }, results,
      history, evidences: evidences.filter((e) => e.referenceYear === census.referenceYear), actions,
      labels: { evidence: EVIDENCE_KINDS, priority: PRIORITIES, status: ACTION_STATUSES }, roles: ROLES,
    };
  }

  async auditLog(limit = 200) {
    return this.prisma.diAuditLog.findMany({ orderBy: { at: 'desc' }, take: Math.min(Math.max(limit, 1), 1000) });
  }
}

export type CensusResults = {
  censusId: string; title: string; referenceYear: number; unitName: string | null; k: number; generatedAt: string; fromSnapshot: boolean;
  responses: number; eligible: number | null; insufficient: boolean;
  participation: { responses: number; eligible: number | null; pct: number | null; kind: 'ESTIMADA'; note: string };
  indicators: { inclusion: Rate | null; equality: Rate | null; discrimination: Rate | null; channels: Rate | null; channelsPartial: Rate | null; pcd: Rate | null };
  diversity: Record<'gender' | 'age' | 'race' | 'pcd' | 'education' | 'area' | 'leadership', Distribution | null>;
  leadership: { leaders: number | null; gender: Distribution | null; race: Distribution | null; pcd: Distribution | null } | null;
  suggestions: Distribution | null;
  roles: Record<string, { externalId: string; signature: string | null }>;
  questions: { id: string; externalId: string; section: string; text: string; type: string; indicator: string | null; comments: number; texts: string[] | null; dist: Distribution | null }[];
};
