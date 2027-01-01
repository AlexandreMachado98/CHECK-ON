import { BadRequestException, ConflictException, ForbiddenException, HttpException, HttpStatus, Injectable, NotFoundException } from '@nestjs/common';
import { ClsService } from 'nestjs-cls';
import { createHash, randomBytes } from 'crypto';
import { PrismaService } from '../prisma/prisma.service';
import { RateLimiter } from '../common/rate-limit';
import { AiAnalyst } from '../ai/ai-analyst';
import { stripIds } from '../ai/strip-ids';
import { StorageService } from '../storage/storage.service';
import {
  ACTION_STATUSES, AnswerRow, Band, CONSULTATION_METHODS, DEFAULT_BANDS, DEFAULT_GROUPS, PILLARS, STATUS_LABELS,
  answerValueOk, bandsProblem, consolidate, dimension, normalizeTopicRow, plainKey, questionImportProblems, suggestTopics, suggestionsForTopic, type Suggestion,
  type QuestionOption,
} from './esg-rules';
import type {
  ActionPlanDto, ActionPlanPatchDto, ConsultationDto, GroupDto, GroupPatchDto, PublicResponseDto, QuestionImportDto, QuestionLinkDto, SettingsDto, SurveyDto, TopicDto, ValidationDto,
} from './esg.dto';
import { VISTEC_TOPICS } from './vistec-temas';
import { VISTEC_MATERIALITY_QUESTIONS, VISTEC_MATERIALITY_SECTIONS, VISTEC_MATERIALITY_TITLE } from './vistec-materialidade';

type Actor = { id: string };
/** Seção de um público: temas (questionário por temas) ou foco e inclusão (questionário importado). */
type SectionCfg = { groupId: string; topicIds: string[]; focus?: string | null; sourceId?: string | null; include?: boolean; label?: string | null };
type SurveyConfig = SectionCfg[];
const included = (config: unknown) => ((config as SurveyConfig) ?? []).filter((c) => c.include !== false);
const QUESTION_SNAPSHOT = { externalId: true, groupId: true, groupName: true, order: true, text: true, topicCodes: true, topicIds: true, linkValidated: true, dimensions: true, options: true, required: true, active: true } as const;

const DAY_MS = 86_400_000;
/** Envio público: tentativas por IP numa janela (proteção contra robôs). */
// Alto o bastante para muita gente respondendo pela mesma rede (mesmo IP); o reenvio é barrado por aparelho.
const PUBLIC_IP_MAX = 200;
const PUBLIC_IP_WINDOW_MS = 60 * 60 * 1000;

const dayDate = (d?: string | null) => (d ? new Date(`${d}T00:00:00Z`) : null);
/** "1 resposta" / "2 respostas" (textos do relatório). */
const nOf = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
const dayOf = (d?: Date | null) => (d ? d.toISOString().slice(0, 10) : null);
const clean = (s?: string | null, max = 2000) => (typeof s === 'string' ? s.trim().slice(0, max) || null : null);

/**
 * Materialidade ESG: temas, públicos, questionários com link público, consolidação (médias sem NA),
 * classificação configurável, evidências, validação da gestão e planos de ação. Tudo isolado por empresa.
 */
@Injectable()
export class EsgService {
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
    const u = await this.prisma.user.findFirst({ where: { id: actor.id }, select: { name: true } });
    return u?.name ?? null;
  }

  private async log(actor: Actor | null, entity: string, entityId: string | null, action: string, detail?: string) {
    await this.prisma.esgAuditLog.create({ data: { entity, entityId, action, detail: detail?.slice(0, 2000) ?? null, actorName: actor ? await this.actorName(actor) : 'Link público' } as never });
  }

  // ── Configuração (metodologia) ─────────────────────────────────────────────

  async settings() {
    const s = await this.prisma.esgSettings.findFirst({});
    return {
      bands: (s?.bands as Band[] | undefined) ?? DEFAULT_BANDS,
      materialityLimit: s?.materialityLimit ?? 4,
      minValidAnswers: s?.minValidAnswers ?? 3,
      methodology: s?.methodology ?? null,
      updatedByName: s?.updatedByName ?? null,
      updatedAt: s?.updatedAt ?? null,
      defaults: { bands: DEFAULT_BANDS, materialityLimit: 4, minValidAnswers: 3 },
    };
  }

  async saveSettings(dto: SettingsDto, actor: Actor) {
    const bands = dto.bands.map((b) => ({ from: Number(b.from), label: String(b.label ?? '').trim().slice(0, 40) }));
    const problem = bandsProblem(bands);
    if (problem) throw new BadRequestException(problem);
    const data = { bands, materialityLimit: dto.materialityLimit, minValidAnswers: dto.minValidAnswers, methodology: clean(dto.methodology, 5000), updatedByName: await this.actorName(actor) };
    const existing = await this.prisma.esgSettings.findFirst({ select: { id: true } });
    if (existing) await this.prisma.esgSettings.update({ where: { id: existing.id }, data });
    else await this.prisma.esgSettings.create({ data: data as never });
    await this.log(actor, 'Metodologia', null, 'ALTERAR', `limite ${dto.materialityLimit}, mínimo ${dto.minValidAnswers}, faixas ${bands.map((b) => `${b.from}:${b.label}`).join(' | ')}`);
    return this.settings();
  }

  // ── Públicos (partes interessadas) ─────────────────────────────────────────

  /** Os públicos da empresa; na primeira vez, cria os iniciais (todos opcionais nos questionários). */
  async groups() {
    let rows = await this.prisma.esgStakeholderGroup.findMany({ orderBy: [{ order: 'asc' }, { name: 'asc' }] });
    if (!rows.length) {
      this.tenant();
      await this.prisma.esgStakeholderGroup.createMany({ data: DEFAULT_GROUPS.map((g, i) => ({ name: g.name, keywords: g.keywords || null, order: i })) as never, skipDuplicates: true });
      rows = await this.prisma.esgStakeholderGroup.findMany({ orderBy: [{ order: 'asc' }, { name: 'asc' }] });
    }
    return rows;
  }

  /** Quantas respostas cada público deu nos questionários do ano. */
  async groupCoverage(year: number) {
    const rows = await this.prisma.esgResponse.groupBy({ by: ['groupId'], where: { survey: { referenceYear: year }, groupId: { not: null } }, _count: { _all: true } });
    return rows.map((r) => ({ groupId: r.groupId as string, responses: r._count._all }));
  }

  async createGroup(dto: GroupDto, actor: Actor) {
    const max = await this.prisma.esgStakeholderGroup.count();
    const g = await this.prisma.esgStakeholderGroup.create({ data: { name: dto.name.trim(), active: dto.active ?? true, weight: dto.weight ?? 1, keywords: clean(dto.keywords, 1000), order: max } as never });
    await this.log(actor, 'Público', g.id, 'CRIAR', g.name);
    return g;
  }

  async updateGroup(id: string, dto: GroupPatchDto, actor: Actor) {
    const g = await this.prisma.esgStakeholderGroup.findFirst({ where: { id } });
    if (!g) throw new NotFoundException('Público não encontrado.');
    const updated = await this.prisma.esgStakeholderGroup.update({
      where: { id },
      data: { name: dto.name?.trim(), active: dto.active, weight: dto.weight, keywords: dto.keywords === undefined ? undefined : clean(dto.keywords, 1000) },
    });
    const changes = [dto.name && dto.name !== g.name ? `nome: ${g.name} → ${dto.name}` : null, dto.active !== undefined && dto.active !== g.active ? (dto.active ? 'ativado' : 'desativado') : null, dto.weight !== undefined && dto.weight !== g.weight ? `peso: ${g.weight} → ${dto.weight}` : null].filter(Boolean);
    await this.log(actor, 'Público', id, 'ALTERAR', `${updated.name}${changes.length ? ` (${changes.join('; ')})` : ''}`);
    return updated;
  }

  async removeGroup(id: string, actor: Actor) {
    const g = await this.prisma.esgStakeholderGroup.findFirst({ where: { id } });
    if (!g) throw new NotFoundException('Público não encontrado.');
    const used = await this.prisma.esgResponse.count({ where: { groupId: id } });
    if (used) throw new ConflictException('Este público já tem respostas: desative-o em vez de excluir (as respostas ficam como evidência).');
    await this.prisma.esgStakeholderGroup.delete({ where: { id } });
    await this.log(actor, 'Público', id, 'EXCLUIR', g.name);
    return { ok: true };
  }

  // ── Temas materiais ────────────────────────────────────────────────────────

  async topics(year: number) {
    return this.prisma.esgTopic.findMany({ where: { referenceYear: year }, orderBy: { code: 'asc' } });
  }

  async years() {
    const [t, s] = await Promise.all([
      this.prisma.esgTopic.groupBy({ by: ['referenceYear'] }),
      this.prisma.esgSurvey.groupBy({ by: ['referenceYear'] }),
    ]);
    return [...new Set([...t.map((x) => x.referenceYear), ...s.map((x) => x.referenceYear)])].sort((a, b) => b - a);
  }

  private async assertGroupIds(ids: string[] | undefined) {
    if (!ids?.length) return [];
    const found = await this.prisma.esgStakeholderGroup.count({ where: { id: { in: ids } } });
    if (found !== new Set(ids).size) throw new BadRequestException('Algum público não foi encontrado.');
    return [...new Set(ids)];
  }

  async createTopic(dto: TopicDto, actor: Actor) {
    const groupIds = await this.assertGroupIds(dto.groupIds);
    const t = await this.prisma.esgTopic.create({
      data: { code: dto.code.trim(), name: dto.name.trim(), description: clean(dto.description), pillar: dto.pillar, groupIds, impactScore: dto.impactScore ?? null, financialScore: dto.financialScore ?? null, classification: clean(dto.classification, 60), referenceYear: dto.referenceYear } as never,
    });
    await this.log(actor, 'Tema', t.id, 'CRIAR', `${t.code} ${t.name} (${t.referenceYear})`);
    await this.relinkByCodes(t.referenceYear);
    return t;
  }

  async updateTopic(id: string, dto: TopicDto, actor: Actor) {
    const t = await this.prisma.esgTopic.findFirst({ where: { id } });
    if (!t) throw new NotFoundException('Tema não encontrado.');
    const groupIds = await this.assertGroupIds(dto.groupIds);
    const updated = await this.prisma.esgTopic.update({
      where: { id },
      data: { code: dto.code.trim(), name: dto.name.trim(), description: clean(dto.description), pillar: dto.pillar, groupIds, impactScore: dto.impactScore ?? null, financialScore: dto.financialScore ?? null, classification: clean(dto.classification, 60) },
    });
    // As respostas já recebidas guardam o código e o nome da época (o histórico não muda).
    await this.log(actor, 'Tema', id, 'ALTERAR', `${t.code} ${t.name} → ${updated.code} ${updated.name}`);
    return updated;
  }

  async removeTopic(id: string, actor: Actor) {
    const t = await this.prisma.esgTopic.findFirst({ where: { id } });
    if (!t) throw new NotFoundException('Tema não encontrado.');
    const answered = (await this.prisma.esgAnswer.count({ where: { topicId: id } })) + (await this.prisma.esgQuestion.count({ where: { topicIds: { has: id } } }));
    if (answered) throw new ConflictException('Este tema já foi avaliado ou está ligado a perguntas de questionários: não pode ser excluído (as respostas são evidência).');
    await this.prisma.esgTopic.delete({ where: { id } });
    await this.log(actor, 'Tema', id, 'EXCLUIR', `${t.code} ${t.name}`);
    return { ok: true };
  }

  /**
   * Temas do questionário VISTEC (36 códigos) no ano: cria só os códigos que ainda não existem — tema já cadastrado não é
   * alterado — e liga as perguntas importadas pelos códigos. Os nomes podem ser editados depois na Matriz.
   */
  async createVistecTopics(year: number, actor: Actor) {
    this.tenant();
    const existing = new Set((await this.topics(year)).map((t) => t.code.trim().toUpperCase()));
    const todo = VISTEC_TOPICS.filter((t) => !existing.has(t.code));
    if (todo.length) await this.prisma.esgTopic.createMany({ data: todo.map((t) => ({ code: t.code, name: t.name, pillar: t.pillar, groupIds: [], referenceYear: year })) as never });
    await this.log(actor, 'Tema', null, 'CADASTRAR MODELO VISTEC', `${todo.length} temas criados, ${VISTEC_TOPICS.length - todo.length} já existiam (${year})`);
    const links = await this.relinkByCodes(year);
    return { created: todo.length, skipped: VISTEC_TOPICS.length - todo.length, linked: links.linked, pendingLinks: links.pending };
  }

  /** Importação por planilha (CSV): confere tudo; sem dryRun grava. Tema com o mesmo código no ano é atualizado. */
  async importTopics(year: number, rows: Record<string, string>[], dryRun: boolean, actor: Actor) {
    const groups = await this.groups();
    const byName = new Map(groups.map((g) => [plainKey(g.name), g.id]));
    const existing = new Map((await this.topics(year)).map((t) => [t.code, t.id]));
    const seen = new Set<string>();
    const results = rows.map((row, i) => {
      const r = normalizeTopicRow(row, byName);
      if (!r.ok) return { line: i + 2, ok: false, error: r.error, code: row.code ?? '' };
      if (seen.has(r.value.code)) return { line: i + 2, ok: false, error: 'código repetido na planilha', code: r.value.code };
      seen.add(r.value.code);
      return { line: i + 2, ok: true, code: r.value.code, name: r.value.name, update: existing.has(r.value.code), value: r.value };
    });
    const valid = results.filter((r) => r.ok) as { value: NonNullable<ReturnType<typeof normalizeTopicRow> & { ok: true }>['value']; update: boolean }[];
    const summary = { results: results.map(({ value: _v, ...r }: { value?: unknown } & Record<string, unknown>) => r), invalid: results.filter((r) => !r.ok).length, created: valid.filter((v) => !v.update).length, updated: valid.filter((v) => v.update).length };
    if (dryRun) return summary;
    this.tenant();
    await this.prisma.$transaction(async (tx) => {
      for (const v of valid) {
        const data = { ...v.value, referenceYear: year };
        const id = existing.get(v.value.code);
        if (id) await tx.esgTopic.update({ where: { id }, data });
        else await tx.esgTopic.create({ data: data as never });
      }
    });
    await this.log(actor, 'Tema', null, 'IMPORTAR', `${summary.created} novos e ${summary.updated} atualizados (${year})`);
    // Perguntas importadas antes dos temas: agora os códigos do arquivo encontram os temas.
    await this.relinkByCodes(year);
    return summary;
  }

  // ── Questionários ──────────────────────────────────────────────────────────

  async surveys(year?: number) {
    const rows = await this.prisma.esgSurvey.findMany({
      where: year ? { referenceYear: year } : {},
      orderBy: { createdAt: 'desc' },
      include: { _count: { select: { responses: true, questions: { where: { active: true } } } } },
    });
    return rows.map(({ _count, ...s }) => ({ ...s, responses: _count.responses, questions: _count.questions }));
  }

  async survey(id: string) {
    const s = await this.prisma.esgSurvey.findFirst({ where: { id }, include: { _count: { select: { responses: true, questions: { where: { active: true } } } }, versions: { orderBy: { version: 'desc' }, select: { version: true, createdAt: true } } } });
    if (!s) throw new NotFoundException('Questionário não encontrado.');
    const { _count, ...rest } = s;
    return { ...rest, responses: _count.responses, questions: _count.questions };
  }

  /** Públicos e temas do questionário: só públicos e temas desta empresa e do ano do questionário. */
  private async validConfig(groups: SurveyDto['groups'], year: number): Promise<SurveyConfig> {
    const config = groups.filter((g) => g.topicIds.length).map((g) => ({ groupId: g.groupId, topicIds: [...new Set(g.topicIds)] }));
    const groupIds = [...new Set(config.map((g) => g.groupId))];
    if (groupIds.length !== config.length) throw new BadRequestException('Um público aparece duas vezes.');
    if (groupIds.length && (await this.prisma.esgStakeholderGroup.count({ where: { id: { in: groupIds } } })) !== groupIds.length) throw new BadRequestException('Algum público não foi encontrado.');
    const topicIds = [...new Set(config.flatMap((g) => g.topicIds))];
    if (topicIds.length && (await this.prisma.esgTopic.count({ where: { id: { in: topicIds }, referenceYear: year } })) !== topicIds.length) {
      throw new BadRequestException(`Algum tema não é do ano ${year}. Use os temas cadastrados para o ano do questionário.`);
    }
    return config;
  }

  private surveyData(dto: SurveyDto, config: SurveyConfig) {
    const startsAt = dayDate(dto.startsAt);
    const endsAt = dto.endsAt ? new Date(`${dto.endsAt}T23:59:59-03:00`) : null;
    if (startsAt && endsAt && endsAt < startsAt) throw new BadRequestException('O prazo de encerramento precisa ser depois do início.');
    return {
      title: dto.title.trim(),
      description: clean(dto.description, 3000),
      referenceYear: dto.referenceYear,
      unitName: clean(dto.unitName, 150),
      anonymous: dto.anonymous ?? true,
      requireJustification: dto.requireJustification ?? false,
      requireAllTopics: dto.requireAllTopics ?? true,
      startsAt,
      endsAt,
      config,
    };
  }

  private snapshot(s: { title: string; description: string | null; referenceYear: number; unitName: string | null; anonymous: boolean; requireJustification: boolean; requireAllTopics: boolean; startsAt: Date | null; endsAt: Date | null; config: unknown; kind?: string }) {
    return { title: s.title, description: s.description, referenceYear: s.referenceYear, unitName: s.unitName, anonymous: s.anonymous, requireJustification: s.requireJustification, requireAllTopics: s.requireAllTopics, startsAt: s.startsAt, endsAt: s.endsAt, config: s.config, kind: s.kind ?? 'TEMAS' };
  }

  /** Retrato da versão (com as perguntas, no questionário importado) para o histórico. */
  private async versionSnapshot(s: Parameters<EsgService['snapshot']>[0] & { id: string }) {
    const base = this.snapshot(s);
    if (s.kind !== 'PERGUNTAS') return base;
    const questions = await this.prisma.esgQuestion.findMany({ where: { surveyId: s.id }, orderBy: [{ groupName: 'asc' }, { order: 'asc' }], select: QUESTION_SNAPSHOT });
    return { ...base, questions };
  }

  async createSurvey(dto: SurveyDto, actor: Actor) {
    const config = await this.validConfig(dto.groups, dto.referenceYear);
    const s = await this.prisma.esgSurvey.create({
      data: { ...this.surveyData(dto, config), publicToken: randomBytes(18).toString('base64url'), createdByName: await this.actorName(actor) } as never,
    });
    await this.log(actor, 'Questionário', s.id, 'CRIAR', s.title);
    return s;
  }

  /** Alterar um questionário já respondido cria uma nova versão; as respostas antigas ficam ligadas à versão delas. */
  async updateSurvey(id: string, dto: SurveyDto, actor: Actor) {
    const current = await this.survey(id);
    let config: SurveyConfig;
    if (current.kind === 'PERGUNTAS') {
      // Questionário importado: as perguntas vêm do arquivo; aqui só se marca quais públicos participam.
      if (dto.referenceYear !== current.referenceYear) throw new BadRequestException('O ano de um questionário importado não muda: importe de novo no outro ano.');
      config = ((current.config as SurveyConfig) ?? []).map((c) => ({ ...c, include: dto.groups.some((g) => g.groupId === c.groupId) }));
      if (!config.some((c) => c.include)) throw new BadRequestException('Marque pelo menos um público.');
    } else config = await this.validConfig(dto.groups, dto.referenceYear);
    if (current.responses > 0 && dto.referenceYear !== current.referenceYear) throw new ConflictException('O questionário já tem respostas: o ano de referência não pode mudar. Duplique para outro ano.');
    const data = this.surveyData(dto, config);
    const newVersion = current.responses > 0 ? current.version + 1 : current.version;
    const before = await this.versionSnapshot(current);
    const updated = await this.prisma.$transaction(async (tx) => {
      if (newVersion !== current.version) {
        // A versão que recebeu as respostas fica guardada antes da mudança.
        await tx.esgSurveyVersion.upsert({ where: { surveyId_version: { surveyId: id, version: current.version } }, create: { surveyId: id, version: current.version, snapshot: before as never }, update: {} });
      }
      return tx.esgSurvey.update({ where: { id }, data: { ...data, version: newVersion } as never });
    });
    await this.log(actor, 'Questionário', id, 'ALTERAR', `${updated.title}${newVersion !== current.version ? ` (nova versão ${newVersion})` : ''}`);
    return updated;
  }

  async duplicateSurvey(id: string, actor: Actor) {
    const s = await this.survey(id);
    const questions = s.kind === 'PERGUNTAS' ? await this.prisma.esgQuestion.findMany({ where: { surveyId: id, active: true }, select: QUESTION_SNAPSHOT }) : [];
    const copy = await this.prisma.esgSurvey.create({
      data: {
        ...this.snapshot(s), title: `${s.title} (cópia)`.slice(0, 200), config: s.config as never, publicToken: randomBytes(18).toString('base64url'), createdByName: await this.actorName(actor),
        ...(questions.length ? { questions: { create: questions.map((q) => ({ ...q, options: q.options as never, tenantId: s.tenantId })) } } : {}),
      } as never,
    });
    await this.log(actor, 'Questionário', copy.id, 'DUPLICAR', `${s.title} → ${copy.title}`);
    return copy;
  }

  async setSurveyStatus(id: string, action: 'publish' | 'close' | 'reopen', actor: Actor) {
    const s = await this.survey(id);
    const config = (s.config as SurveyConfig) ?? [];
    if (action === 'publish' || action === 'reopen') {
      if (s.kind === 'PERGUNTAS') {
        const groupIds = included(config).map((c) => c.groupId);
        if (!(await this.prisma.esgQuestion.count({ where: { surveyId: id, active: true, groupId: { in: groupIds } } }))) throw new BadRequestException('Nenhuma pergunta nos públicos marcados.');
      } else if (!config.length || !config.some((g) => g.topicIds.length)) throw new BadRequestException('Escolha pelo menos um público e os temas dele antes de publicar.');
      if (s.endsAt && s.endsAt < new Date()) throw new BadRequestException('O prazo de encerramento já passou: altere o prazo antes de publicar.');
    }
    const next = action === 'close' ? 'CLOSED' : 'PUBLISHED';
    if (action === 'publish' && s.status !== 'DRAFT') throw new BadRequestException('Só um rascunho pode ser publicado.');
    if (action === 'close' && s.status !== 'PUBLISHED') throw new BadRequestException('Só um questionário publicado pode ser encerrado.');
    if (action === 'reopen' && s.status !== 'CLOSED') throw new BadRequestException('Só um questionário encerrado pode ser reaberto.');
    const snap = next === 'PUBLISHED' ? await this.versionSnapshot(s) : null;
    await this.prisma.$transaction(async (tx) => {
      if (snap) {
        await tx.esgSurveyVersion.upsert({ where: { surveyId_version: { surveyId: id, version: s.version } }, create: { surveyId: id, version: s.version, snapshot: snap as never }, update: {} });
      }
      await tx.esgSurvey.update({ where: { id }, data: { status: next, ...(next === 'PUBLISHED' ? { publishedAt: s.publishedAt ?? new Date(), closedAt: null } : { closedAt: new Date() }) } });
    });
    await this.log(actor, 'Questionário', id, action === 'publish' ? 'PUBLICAR' : action === 'close' ? 'ENCERRAR' : 'REABRIR', s.title);
    // Ao encerrar, o sistema já propõe os planos de ação do ano (como sugestões, para a gestão aprovar).
    const suggestions = action === 'close' ? await this.suggestActions(s.referenceYear, actor, 'auto').catch(() => ({ created: 0 })) : null;
    return { ...(await this.survey(id)), suggestionsCreated: suggestions?.created ?? 0 };
  }

  async removeSurvey(id: string, actor: Actor) {
    const s = await this.survey(id);
    await this.prisma.esgSurvey.delete({ where: { id } });
    await this.log(actor, 'Questionário', id, 'EXCLUIR', `${s.title} (${s.responses} respostas excluídas)`);
    return { ok: true };
  }

  /** Temas sugeridos ao público pelas palavras dele (o gestor confere e muda à vontade). */
  async suggest(groupId: string, year: number) {
    const g = await this.prisma.esgStakeholderGroup.findFirst({ where: { id: groupId } });
    if (!g) throw new NotFoundException('Público não encontrado.');
    const topics = await this.topics(year);
    const byKeyword = suggestTopics(g.keywords, topics);
    const byTopic = topics.filter((t) => t.groupIds.includes(groupId)).map((t) => t.id);
    return { topicIds: [...new Set([...byTopic, ...byKeyword])] };
  }

  // ── Respostas ──────────────────────────────────────────────────────────────

  async responses(filter: { surveyId?: string; year?: number }) {
    const rows = await this.prisma.esgResponse.findMany({
      where: { ...(filter.surveyId ? { surveyId: filter.surveyId } : {}), ...(filter.year ? { survey: { referenceYear: filter.year } } : {}) },
      orderBy: { submittedAt: 'desc' },
      take: 2000,
      include: { answers: { orderBy: { topicCode: 'asc' } }, survey: { select: { title: true, anonymous: true } } },
    });
    return rows.map(({ deviceHash: _hidden, ...r }) => r);
  }

  async removeResponse(id: string, actor: Actor) {
    const r = await this.prisma.esgResponse.findFirst({ where: { id }, select: { id: true, groupName: true, submittedAt: true } });
    if (!r) throw new NotFoundException('Resposta não encontrada.');
    await this.prisma.esgResponse.delete({ where: { id } });
    await this.log(actor, 'Resposta', id, 'EXCLUIR', `${r.groupName} em ${r.submittedAt.toISOString()}`);
    return { ok: true };
  }

  // ── Página pública ─────────────────────────────────────────────────────────

  private async publicSurvey(token: string) {
    const s = await this.prisma.esgSurvey.findUnique({ where: { publicToken: token }, include: { tenant: { select: { name: true, isActive: true } } } });
    if (!s || !s.tenant.isActive) throw new NotFoundException('Questionário não encontrado.');
    return s;
  }

  private openProblem(s: { status: string; startsAt: Date | null; endsAt: Date | null }, now = new Date()): string | null {
    if (s.status === 'DRAFT') return 'Este questionário ainda não foi publicado.';
    if (s.status === 'CLOSED') return 'Este questionário foi encerrado. Obrigado pelo interesse.';
    if (s.startsAt && now < s.startsAt) return `Este questionário abre em ${s.startsAt.toISOString().slice(0, 10).split('-').reverse().join('/')}.`;
    if (s.endsAt && now > s.endsAt) return 'O prazo deste questionário terminou. Obrigado pelo interesse.';
    return null;
  }

  /** O que o respondente vê: públicos e temas (nome e descrição). Nunca as notas da gestão nem outras respostas. */
  async publicView(token: string) {
    const s = await this.publicSurvey(token);
    const closed = this.openProblem(s);
    const base = { kind: s.kind, companyName: s.tenant.name, title: s.title, description: s.description, anonymous: s.anonymous, requireJustification: s.requireJustification, requireAllTopics: s.requireAllTopics, unitName: s.unitName, endsAt: s.endsAt, closed };
    if (closed) return { ...base, groups: [] };
    if (s.kind === 'PERGUNTAS') return { ...base, groups: await this.publicSections(s) };
    const config = (s.config as SurveyConfig) ?? [];
    const groups = await this.prisma.esgStakeholderGroup.findMany({ where: { tenantId: s.tenantId, id: { in: config.map((c) => c.groupId) }, active: true }, orderBy: [{ order: 'asc' }, { name: 'asc' }], select: { id: true, name: true } });
    const topicIds = [...new Set(config.flatMap((c) => c.topicIds))];
    const topics = await this.prisma.esgTopic.findMany({ where: { tenantId: s.tenantId, id: { in: topicIds } }, orderBy: { code: 'asc' }, select: { id: true, code: true, name: true, description: true, pillar: true } });
    const byId = new Map(topics.map((t) => [t.id, t]));
    return {
      ...base,
      scale: [1, 2, 3, 4, 5],
      groups: groups.map((g) => ({
        id: g.id,
        name: g.name,
        topics: (config.find((c) => c.groupId === g.id)?.topicIds ?? []).map((id) => byId.get(id)).filter(Boolean).map((t) => ({ ...t!, pillarLabel: PILLARS[t!.pillar as keyof typeof PILLARS] ?? t!.pillar })),
      })).filter((g) => g.topics.length),
    };
  }

  /** Seções do questionário importado: só os públicos marcados e ativos, cada um com as perguntas dele. */
  private async publicSections(s: { id: string; tenantId: string; config: unknown }) {
    const cfg = included(s.config);
    const groups = await this.prisma.esgStakeholderGroup.findMany({ where: { tenantId: s.tenantId, id: { in: cfg.map((c) => c.groupId) }, active: true }, orderBy: [{ order: 'asc' }, { name: 'asc' }], select: { id: true, name: true } });
    const questions = await this.prisma.esgQuestion.findMany({ where: { tenantId: s.tenantId, surveyId: s.id, active: true, groupId: { in: groups.map((g) => g.id) } }, orderBy: [{ order: 'asc' }, { externalId: 'asc' }], select: { id: true, groupId: true, text: true, dimensions: true, options: true, required: true } });
    // Mesma ordem dos públicos no arquivo importado.
    const position = (id: string) => cfg.findIndex((c) => c.groupId === id);
    return [...groups].sort((a, b) => position(a.id) - position(b.id)).map((g) => ({
      id: g.id,
      // Nome da seção como veio do arquivo (ex.: "Clientes – Suzano"), ligado ao cadastro do público.
      name: cfg.find((c) => c.groupId === g.id)?.label || g.name,
      focus: cfg.find((c) => c.groupId === g.id)?.focus ?? null,
      questions: questions.filter((q) => q.groupId === g.id).map(({ groupId: _g, ...q }) => q),
    })).filter((g) => g.questions.length);
  }

  async publicSubmit(token: string, dto: PublicResponseDto, ip: string | undefined) {
    const ipKey = `esg-ip:${ip ?? 'desconhecido'}`;
    if (await this.ipLimiter.isBlocked(ipKey)) throw new HttpException('Muitos envios deste aparelho. Tente de novo mais tarde.', HttpStatus.TOO_MANY_REQUESTS);
    await this.ipLimiter.hit(ipKey);
    // Robôs preenchem o campo escondido: finge que gravou e não grava nada.
    if (dto.website?.trim()) return { ok: true, protocol: randomBytes(4).toString('hex').toUpperCase() };
    const s = await this.publicSurvey(token);
    const closed = this.openProblem(s);
    if (closed) throw new BadRequestException(closed);
    if (s.kind === 'PERGUNTAS') return this.submitQuestions(s, dto);
    const config = (s.config as SurveyConfig) ?? [];
    const groupCfg = config.find((c) => c.groupId === dto.groupId);
    const group = groupCfg ? await this.prisma.esgStakeholderGroup.findFirst({ where: { tenantId: s.tenantId, id: dto.groupId, active: true } }) : null;
    if (!groupCfg || !group) throw new BadRequestException('Escolha um dos públicos deste questionário.');
    const allowed = new Set(groupCfg.topicIds);
    const answers = dto.answers.filter((a) => a.topicId && allowed.has(a.topicId));
    if (answers.length !== dto.answers.length) throw new BadRequestException('Algum tema não faz parte das perguntas do seu público.');
    if (new Set(answers.map((a) => a.topicId)).size !== answers.length) throw new BadRequestException('Um tema foi respondido duas vezes.');
    if (s.requireAllTopics && answers.length !== allowed.size) throw new BadRequestException('Responda todos os temas (use NA quando não souber avaliar).');
    if (!answers.length) throw new BadRequestException('Avalie pelo menos um tema.');
    if (s.requireJustification && answers.some((a) => (a.impact != null || a.financial != null) && !clean(a.justification))) throw new BadRequestException('Escreva a justificativa de cada tema avaliado.');
    if (answers.some((a) => !a.topicId)) throw new BadRequestException('Informe o tema de cada resposta.');
    // Duplicidade: o mesmo aparelho (hash, sem dado pessoal) e, no identificado, o mesmo nome e contato.
    const { name, contact, deviceHash } = await this.respondent(s, dto);
    const topics = await this.prisma.esgTopic.findMany({ where: { tenantId: s.tenantId, id: { in: answers.map((a) => a.topicId!) } }, select: { id: true, code: true, name: true, pillar: true } });
    const byId = new Map(topics.map((t) => [t.id, t]));
    const created = await this.prisma.esgResponse.create({
      data: {
        tenantId: s.tenantId,
        surveyId: s.id,
        surveyVersion: s.version,
        groupId: group.id,
        groupName: group.name,
        unitName: clean(dto.unitName, 150) ?? s.unitName,
        respondentName: name,
        respondentContact: contact,
        suggestions: clean(dto.suggestions),
        newTopics: clean(dto.newTopics),
        deviceHash,
        answers: {
          create: answers.map((a) => {
            const t = byId.get(a.topicId!)!;
            return { tenantId: s.tenantId, topicId: t.id, topicCode: t.code, topicName: t.name, pillar: t.pillar, impact: a.impact ?? null, financial: a.financial ?? null, justification: clean(a.justification, 1000) };
          }),
        },
      },
      select: { id: true, submittedAt: true },
    });
    return { ok: true, protocol: created.id.slice(0, 8).toUpperCase(), submittedAt: created.submittedAt };
  }

  /** Identificação e duplicidade (mesmo aparelho; no identificado, mesmo nome e contato). */
  private async respondent(s: { id: string; tenantId: string; anonymous: boolean }, dto: PublicResponseDto) {
    const name = s.anonymous ? null : clean(dto.respondentName, 150);
    const contact = s.anonymous ? null : clean(dto.respondentContact, 150);
    if (!s.anonymous && !name) throw new BadRequestException('Informe o seu nome: este questionário é identificado.');
    const deviceHash = createHash('sha256').update(`${s.id}:${dto.deviceId}`).digest('hex');
    if (await this.prisma.esgResponse.count({ where: { tenantId: s.tenantId, surveyId: s.id, deviceHash } })) throw new ConflictException('Este aparelho já enviou resposta para este questionário. Obrigado!');
    if (name && (await this.prisma.esgResponse.count({ where: { tenantId: s.tenantId, surveyId: s.id, respondentName: { equals: name, mode: 'insensitive' }, respondentContact: contact } }))) {
      throw new ConflictException('Já existe uma resposta com este nome e contato. Obrigado!');
    }
    return { name, contact, deviceHash };
  }

  /** Resposta do questionário importado: só as perguntas do público escolhido, nas alternativas de cada pergunta. */
  private async submitQuestions(s: { id: string; tenantId: string; anonymous: boolean; version: number; unitName: string | null; config: unknown }, dto: PublicResponseDto) {
    const cfg = included(s.config).find((c) => c.groupId === dto.groupId);
    const group = cfg ? await this.prisma.esgStakeholderGroup.findFirst({ where: { tenantId: s.tenantId, id: dto.groupId, active: true } }) : null;
    if (!cfg || !group) throw new BadRequestException('Escolha um dos públicos deste questionário.');
    const questions = await this.prisma.esgQuestion.findMany({ where: { tenantId: s.tenantId, surveyId: s.id, groupId: group.id, active: true } });
    const byId = new Map(questions.map((q) => [q.id, q]));
    if (dto.answers.some((a) => !a.questionId || !byId.has(a.questionId))) throw new BadRequestException('Alguma pergunta não faz parte do questionário do seu público.');
    if (new Set(dto.answers.map((a) => a.questionId)).size !== dto.answers.length) throw new BadRequestException('Uma pergunta foi respondida duas vezes.');
    for (const a of dto.answers) {
      const q = byId.get(a.questionId!)!;
      const options = q.options as QuestionOption[];
      const asks = (d: string) => q.dimensions.includes(d);
      if ((asks('IMPACTO') && !answerValueOk(a.impact, options)) || (asks('FINANCEIRA') && !answerValueOk(a.financial, options))) throw new BadRequestException(`Responda as duas escalas da pergunta ${q.externalId} com uma das alternativas.`);
      if ((!asks('IMPACTO') && a.impact != null) || (!asks('FINANCEIRA') && a.financial != null)) throw new BadRequestException(`A pergunta ${q.externalId} não tem essa escala.`);
    }
    const answered = new Set(dto.answers.map((a) => a.questionId));
    const missing = questions.filter((q) => q.required && !answered.has(q.id));
    if (missing.length) throw new BadRequestException(`Responda as perguntas obrigatórias (${missing.map((q) => q.externalId).slice(0, 5).join(', ')}).`);
    if (!dto.answers.length) throw new BadRequestException('Responda pelo menos uma pergunta.');
    const who = await this.respondent(s, dto);
    const created = await this.prisma.esgResponse.create({
      data: {
        tenantId: s.tenantId, surveyId: s.id, surveyVersion: s.version, groupId: group.id, groupName: cfg.label || group.name,
        unitName: clean(dto.unitName, 150) ?? s.unitName, respondentName: who.name, respondentContact: who.contact,
        suggestions: clean(dto.suggestions), newTopics: clean(dto.newTopics), deviceHash: who.deviceHash,
        answers: {
          create: dto.answers.map((a) => {
            const q = byId.get(a.questionId!)!;
            return { tenantId: s.tenantId, questionId: q.id, topicCode: q.externalId, topicName: q.text.slice(0, 2000), pillar: '', impact: q.dimensions.includes('IMPACTO') ? a.impact ?? null : null, financial: q.dimensions.includes('FINANCEIRA') ? a.financial ?? null : null, justification: clean(a.justification, 1000) };
          }),
        },
      },
      select: { id: true, submittedAt: true },
    });
    return { ok: true, protocol: created.id.slice(0, 8).toUpperCase(), submittedAt: created.submittedAt };
  }

  // ── Resultados ─────────────────────────────────────────────────────────────

  /** Consolidação por tema no ano (ou num questionário): médias ponderadas pelos públicos, sem NA. */
  async results(year: number, surveyId?: string) {
    const responseWhere = { survey: { referenceYear: year }, ...(surveyId ? { surveyId } : {}) };
    const [settings, topics, groups, answers, questionAnswers] = await Promise.all([
      this.settings(),
      this.topics(year),
      this.groups(),
      this.prisma.esgAnswer.findMany({
        where: { questionId: null, response: responseWhere },
        select: { topicId: true, impact: true, financial: true, response: { select: { groupId: true } } },
      }),
      // Perguntas importadas: só entram nos temas depois que a gestão valida o vínculo pergunta → temas.
      this.prisma.esgAnswer.findMany({
        where: { question: { linkValidated: true }, response: responseWhere },
        select: { impact: true, financial: true, response: { select: { groupId: true } }, question: { select: { topicIds: true, dimensions: true } } },
      }),
    ]);
    const weights = new Map(groups.map((g) => [g.id, g.weight]));
    const rows: AnswerRow[] = [
      ...answers.map((a) => ({ topicId: a.topicId, groupId: a.response.groupId, impact: a.impact, financial: a.financial })),
      ...questionAnswers.flatMap((a) => a.question!.topicIds.map((topicId) => ({
        topicId,
        groupId: a.response.groupId,
        impact: a.question!.dimensions.includes('IMPACTO') ? a.impact : undefined,
        financial: a.question!.dimensions.includes('FINANCEIRA') ? a.financial : undefined,
      }))),
    ];
    const stats = consolidate(topics.map((t) => t.id), rows, weights, { bands: settings.bands, limit: settings.materialityLimit, minValid: settings.minValidAnswers });
    const byTopic = new Map(stats.map((s) => [s.topicId, s]));
    return {
      year,
      settings,
      weights: groups.map((g) => ({ groupId: g.id, name: g.name, weight: g.weight })),
      statusLabels: STATUS_LABELS,
      topics: topics.map((t) => ({ id: t.id, code: t.code, name: t.name, pillar: t.pillar, managementImpact: t.impactScore, managementFinancial: t.financialScore, classification: t.classification, ...byTopic.get(t.id)! })),
    };
  }

  /** Visão geral do ano: totais, participação, temas mais relevantes, por pilar, cobertura e comparação com o ano anterior. */
  async overview(year: number) {
    const [res, surveys, prev, responses, groups, questions, allAnswers] = await Promise.all([
      this.results(year),
      this.prisma.esgSurvey.findMany({ where: { referenceYear: year }, select: { id: true, status: true, config: true } }),
      this.results(year - 1).catch(() => null),
      this.prisma.esgResponse.groupBy({ by: ['groupName'], where: { survey: { referenceYear: year } }, _count: { _all: true } }),
      this.groups(),
      this.prisma.esgQuestion.findMany({ where: { survey: { referenceYear: year }, active: true }, select: { groupId: true, topicIds: true, topicCodes: true } }),
      this.prisma.esgAnswer.findMany({ where: { response: { survey: { referenceYear: year } } }, select: { impact: true, financial: true, response: { select: { groupName: true } }, question: { select: { dimensions: true } } }, take: 100_000 }),
    ]);
    const topics = res.topics;
    const relevance = (t: (typeof topics)[number]) => Math.max(t.impact.average ?? 0, t.financial.average ?? 0);
    const coverage = groups.map((g) => {
      const ids = new Set([
        ...surveys.flatMap((s) => ((s.config as SurveyConfig) ?? []).filter((c) => c.groupId === g.id).flatMap((c) => c.topicIds)),
        ...questions.filter((q) => q.groupId === g.id).flatMap((q) => q.topicIds),
      ]);
      return { groupId: g.id, name: g.name, active: g.active, topics: ids.size };
    });
    // Temas da matriz que nenhum questionário do ano consultou (nem por tema, nem por pergunta ligada ou código citado).
    const consulted = new Set([...surveys.flatMap((s) => ((s.config as SurveyConfig) ?? []).flatMap((c) => c.topicIds)), ...questions.flatMap((q) => q.topicIds)]);
    const citedCodes = new Set(questions.flatMap((q) => q.topicCodes.map((c) => c.trim().toUpperCase())));
    const uncoveredTopics = topics.filter((t) => !consulted.has(t.id) && !citedCodes.has(t.code.trim().toUpperCase())).map((t) => ({ id: t.id, code: t.code, name: t.name }));
    // Comparativo entre públicos: todas as notas dadas por cada público (NA à parte, sem nota zero).
    const one = { bands: res.settings.bands, limit: res.settings.materialityLimit, minValid: 1 };
    const groupComparison = responses.map((r) => {
      const mine = allAnswers.filter((a) => a.response.groupName === r.groupName);
      const dim = (key: 'impact' | 'financial', d: string) => dimension(mine.filter((a) => !a.question || a.question.dimensions.includes(d)).map((a) => ({ value: a[key], weight: 1 })), one);
      const impact = dim('impact', 'IMPACTO');
      const financial = dim('financial', 'FINANCEIRA');
      const total = impact.valid + impact.na + financial.valid + financial.na;
      return { group: r.groupName, respondents: r._count._all, impact: impact.average, financial: financial.average, valid: impact.valid + financial.valid, naPct: total ? Math.round(((impact.na + financial.na) / total) * 1000) / 10 : null };
    }).sort((a, b) => b.respondents - a.respondents);
    const pillar = (Object.keys(PILLARS) as (keyof typeof PILLARS)[]).map((p) => {
      const list = topics.filter((t) => t.pillar === p);
      const avg = (vals: (number | null)[]) => { const v = vals.filter((x): x is number => x != null); return v.length ? Math.round((v.reduce((a, b) => a + b, 0) / v.length) * 100) / 100 : null; };
      return { pillar: p, label: PILLARS[p], topics: list.length, material: list.filter((t) => t.status !== 'ABAIXO' && t.status !== 'PENDENTE').length, impact: avg(list.map((t) => t.impact.average)), financial: avg(list.map((t) => t.financial.average)) };
    });
    return {
      year,
      totals: {
        topics: topics.length,
        surveys: surveys.length,
        published: surveys.filter((s) => s.status !== 'DRAFT').length,
        responses: responses.reduce((s, r) => s + r._count._all, 0),
        groupsConsulted: responses.length,
        material: topics.filter((t) => ['AMBAS', 'IMPACTO', 'FINANCEIRA'].includes(t.status)).length,
        pending: topics.filter((t) => t.status === 'PENDENTE').length,
      },
      participation: responses.map((r) => ({ group: r.groupName, responses: r._count._all })).sort((a, b) => b.responses - a.responses),
      topTopics: topics.filter((t) => t.status !== 'PENDENTE').sort((a, b) => relevance(b) - relevance(a)).slice(0, 10),
      critical: topics.filter((t) => t.impact.band === 'Crítica' || t.financial.band === 'Crítica' || (!t.impact.insufficient && (t.impact.average ?? 0) >= 4.5) || (!t.financial.insufficient && (t.financial.average ?? 0) >= 4.5)),
      pendingTopics: topics.filter((t) => t.status === 'PENDENTE').map((t) => ({ id: t.id, code: t.code, name: t.name })),
      pillars: pillar,
      coverage,
      uncoveredTopics,
      groupComparison,
      ranking: topics.filter((t) => t.status !== 'PENDENTE').sort((a, b) => relevance(b) - relevance(a)).map((t, i) => ({ rank: i + 1, id: t.id, code: t.code, name: t.name, impact: t.impact.average, financial: t.financial.average, status: t.status })),
      comparison: prev && prev.topics.length
        ? topics.map((t) => {
            const before = prev.topics.find((p) => p.code === t.code);
            return { code: t.code, name: t.name, impactNow: t.impact.average, impactBefore: before?.impact.average ?? null, financialNow: t.financial.average, financialBefore: before?.financial.average ?? null };
          }).filter((c) => c.impactBefore != null || c.financialBefore != null)
        : [],
    };
  }

  /** Respostas de um tema (para o clique na matriz): notas, público e justificativas, sem identificação. */
  async topicDetail(topicId: string, year: number) {
    const t = await this.prisma.esgTopic.findFirst({ where: { id: topicId } });
    if (!t) throw new NotFoundException('Tema não encontrado.');
    const answers = await this.prisma.esgAnswer.findMany({
      where: { OR: [{ topicId }, { question: { linkValidated: true, topicIds: { has: topicId } } }], response: { survey: { referenceYear: year } } },
      orderBy: { response: { submittedAt: 'desc' } },
      take: 500,
      select: { impact: true, financial: true, justification: true, questionId: true, topicCode: true, response: { select: { groupName: true, submittedAt: true, survey: { select: { title: true } } } } },
    });
    return { topic: t, answers: answers.map((a) => ({ impact: a.impact, financial: a.financial, justification: a.justification, question: a.questionId ? a.topicCode : null, group: a.response.groupName, survey: a.response.survey.title, submittedAt: a.response.submittedAt })) };
  }

  // ── Questionário importado (CSV) ───────────────────────────────────────────

  /**
   * Grava o questionário interpretado do CSV (a prévia do portal já foi conferida pelo gestor). Sem surveyId cria um
   * novo (barra nome repetido no ano); com surveyId e confirmação, substitui as perguntas: as respondidas que saíram
   * ficam guardadas fora do formulário, e o questionário com respostas ganha nova versão. Notas da matriz não mudam.
   */
  async importQuestions(dto: QuestionImportDto, actor: Actor) {
    const tenantId = this.tenant();
    const groups = await this.groups();
    const problems = questionImportProblems(dto.sections, dto.questions, new Set(groups.map((g) => g.id)));
    if (problems.length) throw new BadRequestException(problems.slice(0, 8).join(' '));
    const target = dto.surveyId ? await this.survey(dto.surveyId) : null;
    if (target) {
      if (target.kind !== 'PERGUNTAS') throw new BadRequestException('Só um questionário importado por CSV recebe nova importação.');
      if (target.referenceYear !== dto.referenceYear) throw new BadRequestException('A reimportação precisa ser no mesmo ano do questionário.');
      if (!dto.confirmReplace) throw new ConflictException('Confirme a substituição das perguntas do questionário existente.');
    } else {
      const same = await this.prisma.esgSurvey.findFirst({ where: { referenceYear: dto.referenceYear, title: { equals: dto.title.trim(), mode: 'insensitive' } }, select: { title: true } });
      if (same) throw new ConflictException(`Já existe o questionário "${same.title}" em ${dto.referenceYear}. Escolha atualizar esse questionário ou mude o nome.`);
    }
    const sections = dto.sections.filter((x) => x.include);
    const topics = await this.topics(dto.referenceYear);
    const byCode = new Map(topics.map((t) => [t.code.trim().toUpperCase(), t.id]));
    const actorName = await this.actorName(actor);
    const existing = target ? await this.prisma.esgQuestion.findMany({ where: { surveyId: target.id }, include: { _count: { select: { answers: true } } } }) : [];
    const newVersion = target && target.responses > 0 ? target.version + 1 : target?.version ?? 1;
    const before = target && newVersion !== target.version ? await this.versionSnapshot(target) : null;

    const result = await this.prisma.$transaction(async (tx) => {
      // Públicos: o escolhido na prévia, o de mesmo nome no cadastro, ou um novo cadastro (nunca apaga nenhum).
      const byName = new Map(groups.map((g) => [plainKey(g.name.trim()), { id: g.id, name: g.name }]));
      const createdGroups: string[] = [];
      const sectionGroup = new Map<string, { id: string; name: string }>();
      for (const sec of sections) {
        let g = sec.groupId ? groups.find((x) => x.id === sec.groupId) ?? null : byName.get(plainKey(sec.name.trim())) ?? null;
        if (!g) {
          g = await tx.esgStakeholderGroup.create({ data: { name: sec.name.trim().slice(0, 120), order: groups.length + createdGroups.length } as never, select: { id: true, name: true } });
          createdGroups.push(g.name);
          byName.set(plainKey(g.name), g);
        }
        sectionGroup.set(sec.key, { id: g.id, name: g.name });
      }
      if (new Set([...sectionGroup.values()].map((g) => g.id)).size !== sectionGroup.size) throw new BadRequestException('Dois públicos do arquivo ficaram ligados ao mesmo cadastro de parte interessada.');

      const rows = dto.questions.filter((q) => sectionGroup.has(q.sectionKey)).map((q) => {
        const codes = [...new Set(q.topicCodes.map((c) => c.trim()).filter(Boolean))];
        const ids = [...new Set(codes.map((c) => byCode.get(c.toUpperCase())).filter((x): x is string => !!x))];
        const g = sectionGroup.get(q.sectionKey)!;
        const label = sections.find((x) => x.key === q.sectionKey)!.name.trim().slice(0, 120) || g.name;
        return {
          externalId: q.externalId.trim(), groupId: g.id, groupName: label, order: q.order, text: q.text.trim(), topicCodes: codes, topicIds: ids,
          // Um só código conhecido: vínculo direto. Vários códigos ou nenhum: a gestão confere antes de entrar nos temas.
          linkValidated: codes.length === 1 && ids.length === 1, linkValidatedByName: null as string | null,
          dimensions: [...new Set(q.dimensions)], options: q.options.map((o) => ({ value: o.value, label: o.label.trim() })), required: q.required,
        };
      });
      const config: SurveyConfig = sections.map((sec) => ({ groupId: sectionGroup.get(sec.key)!.id, topicIds: [], focus: clean(sec.focus, 1000), sourceId: sec.key, include: true, label: sec.name.trim().slice(0, 120) || null }));
      const fields = { ...this.surveyData({ ...dto, groups: [] } as SurveyDto, config), kind: 'PERGUNTAS', requireJustification: false, requireAllTopics: false };

      if (!target) {
        const created = await tx.esgSurvey.create({ data: { ...fields, publicToken: randomBytes(18).toString('base64url'), createdByName: actorName, questions: { create: rows.map((r) => ({ ...r, tenantId })) } } as never, select: { id: true, title: true } });
        return { survey: created, created: rows.length, updated: 0, archived: 0, removed: 0, createdGroups, rows };
      }
      if (before) await tx.esgSurveyVersion.upsert({ where: { surveyId_version: { surveyId: target.id, version: target.version } }, create: { surveyId: target.id, version: target.version, snapshot: before as never }, update: {} });
      const old = new Map(existing.map((q) => [q.externalId, q]));
      let created = 0, updated = 0, archived = 0, removed = 0;
      for (const r of rows) {
        const prev = old.get(r.externalId);
        if (!prev) { await tx.esgQuestion.create({ data: { ...r, tenantId, surveyId: target.id } as never }); created++; continue; }
        // Mesmos códigos: mantém o vínculo que a gestão já conferiu.
        const sameCodes = [...prev.topicCodes].sort().join('|') === [...r.topicCodes].sort().join('|');
        await tx.esgQuestion.update({ where: { id: prev.id }, data: { ...r, ...(sameCodes ? { topicIds: prev.topicIds, linkValidated: prev.linkValidated, linkValidatedByName: prev.linkValidatedByName } : {}), active: true } });
        updated++;
      }
      const keep = new Set(rows.map((r) => r.externalId));
      for (const q of existing.filter((x) => !keep.has(x.externalId))) {
        if (q._count.answers) { await tx.esgQuestion.update({ where: { id: q.id }, data: { active: false } }); archived++; }
        else { await tx.esgQuestion.delete({ where: { id: q.id } }); removed++; }
      }
      const saved = await tx.esgSurvey.update({ where: { id: target.id }, data: { ...fields, version: newVersion } as never, select: { id: true, title: true } });
      return { survey: saved, created, updated, archived, removed, createdGroups, rows };
    });
    const unknownCodes = [...new Set(result.rows.flatMap((r) => r.topicCodes).filter((c) => !byCode.has(c.toUpperCase())))];
    const pendingLinks = result.rows.filter((r) => !r.linkValidated).length;
    await this.log(actor, 'Questionário', result.survey.id, target ? 'REIMPORTAR' : 'IMPORTAR', `${result.survey.title}: ${result.rows.length} perguntas em ${sections.length} públicos (${result.created} novas, ${result.updated} atualizadas, ${result.archived} guardadas com respostas, ${result.removed} retiradas)${result.createdGroups.length ? `; públicos cadastrados: ${result.createdGroups.join(', ')}` : ''}`);
    const { rows: _rows, ...summary } = result;
    return { ...summary, questions: result.rows.length, unknownCodes, pendingLinks, newVersion: target ? newVersion !== target.version : false };
  }

  /**
   * Questionário de materialidade da VISTEC (CSV da empresa, 50 perguntas em 7 públicos) cadastrado como rascunho no ano.
   * Cada público vai para o cadastro de mesmo nome (ou de mesma primeira palavra, ex.: "Clientes – Suzano" → "Clientes");
   * sem correspondência, vira um público novo. O participante vê o nome do arquivo.
   */
  async createVistecTemplate(year: number, actor: Actor) {
    const groups = await this.groups();
    const first = (s: string) => plainKey(s).split(/[^a-z0-9]+/).find((w) => w.length >= 4) ?? '';
    const match = (name: string) => {
      const exact = groups.find((g) => plainKey(g.name) === plainKey(name));
      if (exact) return exact.id;
      const hits = groups.filter((g) => first(g.name) === first(name));
      return hits.length === 1 ? hits[0].id : null;
    };
    const used = new Set<string>();
    const sections = VISTEC_MATERIALITY_SECTIONS.map((sec) => {
      const id = match(sec.name);
      const groupId = id && !used.has(id) ? id : null;
      if (groupId) used.add(groupId);
      return { ...sec, groupId, include: true };
    });
    return this.importQuestions({ title: VISTEC_MATERIALITY_TITLE, referenceYear: year, anonymous: true, sections, questions: VISTEC_MATERIALITY_QUESTIONS.map((q) => ({ ...q, topicCodes: [...q.topicCodes], dimensions: [...q.dimensions], options: q.options.map((o) => ({ ...o })) })) } as QuestionImportDto, actor);
  }

  /** Perguntas do questionário importado, por público, com vínculos e indicadores (médias sem NA, % de NA). */
  async surveyQuestions(id: string) {
    const s = await this.survey(id);
    if (s.kind !== 'PERGUNTAS') throw new BadRequestException('Este questionário é por temas, sem perguntas importadas.');
    const [questions, settings, answers, respondents, topics, groups] = await Promise.all([
      this.prisma.esgQuestion.findMany({ where: { surveyId: id }, orderBy: [{ order: 'asc' }, { externalId: 'asc' }] }),
      this.settings(),
      this.prisma.esgAnswer.findMany({ where: { response: { surveyId: id }, questionId: { not: null } }, select: { questionId: true, impact: true, financial: true } }),
      this.prisma.esgResponse.groupBy({ by: ['groupId'], where: { surveyId: id }, _count: { _all: true } }),
      this.prisma.esgTopic.findMany({ where: { referenceYear: s.referenceYear }, orderBy: { code: 'asc' }, select: { id: true, code: true, name: true, pillar: true } }),
      this.groups(),
    ]);
    const opts = { bands: settings.bands, limit: settings.materialityLimit, minValid: settings.minValidAnswers };
    const cfg = (s.config as SurveyConfig) ?? [];
    return {
      survey: { id: s.id, title: s.title, status: s.status, publicToken: s.publicToken, referenceYear: s.referenceYear, version: s.version, responses: s.responses },
      sections: cfg.map((c) => ({
        groupId: c.groupId,
        name: c.label || (groups.find((g) => g.id === c.groupId)?.name ?? questions.find((q) => q.groupId === c.groupId)?.groupName ?? '—'),
        registryName: groups.find((g) => g.id === c.groupId)?.name ?? null,
        groupActive: groups.find((g) => g.id === c.groupId)?.active ?? false,
        focus: c.focus ?? null,
        include: c.include !== false,
        respondents: respondents.find((r) => r.groupId === c.groupId)?._count._all ?? 0,
        questions: questions.filter((q) => q.groupId === c.groupId && q.active).length,
      })),
      questions: questions.map((q) => {
        const mine = answers.filter((a) => a.questionId === q.id);
        return {
          ...q,
          answers: mine.length,
          impact: q.dimensions.includes('IMPACTO') ? dimension(mine.map((a) => ({ value: a.impact, weight: 1 })), opts) : null,
          financial: q.dimensions.includes('FINANCEIRA') ? dimension(mine.map((a) => ({ value: a.financial, weight: 1 })), opts) : null,
        };
      }),
      topics,
    };
  }

  /** Vínculo pergunta → temas da matriz, conferido pela gestão (só validado entra na média dos temas). */
  async updateQuestionLinks(id: string, dto: QuestionLinkDto, actor: Actor) {
    const q = await this.prisma.esgQuestion.findFirst({ where: { id }, include: { survey: { select: { referenceYear: true } } } });
    if (!q) throw new NotFoundException('Pergunta não encontrada.');
    const ids = [...new Set(dto.topicIds)];
    if (ids.length && (await this.prisma.esgTopic.count({ where: { id: { in: ids }, referenceYear: q.survey.referenceYear } })) !== ids.length) throw new BadRequestException(`Algum tema não é de ${q.survey.referenceYear}.`);
    if (dto.validated && !ids.length) throw new BadRequestException('Escolha pelo menos um tema antes de validar o vínculo.');
    const name = dto.validated ? await this.actorName(actor) : null;
    const updated = await this.prisma.esgQuestion.update({ where: { id }, data: { topicIds: ids, linkValidated: dto.validated, linkValidatedByName: name } });
    await this.log(actor, 'Pergunta', id, dto.validated ? 'VALIDAR VÍNCULO' : 'ALTERAR VÍNCULO', `${q.externalId}: ${ids.length} tema(s)${dto.validated ? ' (validado)' : ' (pendente)'}`);
    return updated;
  }

  /**
   * Liga pelos códigos do arquivo (temas_codigos) as perguntas que ainda estão sem tema — por exemplo, importadas antes
   * de os temas do ano serem cadastrados. Um só código encontrado: vínculo direto; vários: ficam aguardando validação.
   * Não mexe em vínculo já validado nem em vínculo escolhido à mão.
   */
  async relinkByCodes(year: number, surveyId?: string) {
    const topics = await this.topics(year);
    const byCode = new Map(topics.map((t) => [t.code.trim().toUpperCase(), t.id]));
    const questions = await this.prisma.esgQuestion.findMany({
      where: { active: true, linkValidated: false, topicIds: { isEmpty: true }, topicCodes: { isEmpty: false }, survey: { referenceYear: year, ...(surveyId ? { id: surveyId } : {}) } },
      select: { id: true, topicCodes: true },
    });
    let linked = 0;
    let direct = 0;
    for (const q of questions) {
      const ids = [...new Set(q.topicCodes.map((c) => byCode.get(c.trim().toUpperCase())).filter((x): x is string => !!x))];
      if (!ids.length) continue;
      const auto = q.topicCodes.length === 1 && ids.length === 1;
      await this.prisma.esgQuestion.update({ where: { id: q.id }, data: { topicIds: ids, linkValidated: auto } });
      linked++;
      if (auto) direct++;
    }
    return { linked, direct, pending: linked - direct, withoutTopic: questions.length - linked };
  }

  async relinkSurvey(surveyId: string, actor: Actor) {
    const s = await this.survey(surveyId);
    const r = await this.relinkByCodes(s.referenceYear, surveyId);
    await this.log(actor, 'Pergunta', null, 'VINCULAR PELOS CÓDIGOS', `${s.title}: ${r.linked} ligada(s), ${r.direct} direta(s), ${r.pending} aguardando validação`);
    return r;
  }

  /** Valida de uma vez os vínculos escolhidos (só os que já têm tema). */
  async validateLinks(surveyId: string, questionIds: string[], actor: Actor) {
    await this.survey(surveyId);
    const name = await this.actorName(actor);
    const r = await this.prisma.esgQuestion.updateMany({ where: { surveyId, id: { in: questionIds }, linkValidated: false, topicIds: { isEmpty: false } }, data: { linkValidated: true, linkValidatedByName: name } });
    await this.log(actor, 'Pergunta', null, 'VALIDAR VÍNCULO', `${r.count} vínculo(s) validados no questionário ${surveyId}`);
    return { validated: r.count };
  }

  // ── Outros métodos de consulta e evidências ────────────────────────────────

  async consultations(year: number) {
    return this.prisma.esgConsultation.findMany({ where: { referenceYear: year }, orderBy: { date: 'desc' } });
  }

  async createConsultation(dto: ConsultationDto, actor: Actor) {
    const tenantId = this.tenant();
    const group = dto.groupId ? await this.prisma.esgStakeholderGroup.findFirst({ where: { id: dto.groupId } }) : null;
    if (dto.groupId && !group) throw new BadRequestException('Público não encontrado.');
    const urls = (dto.attachmentUrls ?? []).map((u) => this.storage.canonicalUrl(u));
    if (urls.some((u) => !u.includes(`/esg-evidence/${tenantId}/`))) throw new BadRequestException('Anexe os arquivos pelo botão de envio (só valem arquivos enviados por esta plataforma).');
    const c = await this.prisma.esgConsultation.create({
      data: { groupId: group?.id ?? null, groupName: group?.name ?? null, method: dto.method, title: dto.title.trim(), description: clean(dto.description, 3000), date: dayDate(dto.date)!, referenceYear: dto.referenceYear, attachmentUrls: urls, createdByName: await this.actorName(actor) } as never,
    });
    await this.log(actor, 'Consulta', c.id, 'CRIAR', `${CONSULTATION_METHODS[c.method as keyof typeof CONSULTATION_METHODS] ?? c.method}: ${c.title}`);
    return c;
  }

  async setConsultationDate(id: string, date: string, actor: Actor) {
    const c = await this.prisma.esgConsultation.findFirst({ where: { id } });
    if (!c) throw new NotFoundException('Registro não encontrado.');
    await this.prisma.esgConsultation.update({ where: { id }, data: { date: dayDate(date)! } });
    await this.log(actor, 'Consulta', id, 'ALTERAR DATA', `${c.title}: ${c.date.toISOString().slice(0, 10)} → ${date}`);
    return { ok: true };
  }

  async removeConsultation(id: string, actor: Actor) {
    const c = await this.prisma.esgConsultation.findFirst({ where: { id } });
    if (!c) throw new NotFoundException('Registro não encontrado.');
    await this.prisma.esgConsultation.delete({ where: { id } });
    await this.log(actor, 'Consulta', id, 'EXCLUIR', c.title);
    return { ok: true };
  }

  async uploadEvidence(file: { buffer: Buffer; mimetype: string } | undefined) {
    if (!file) throw new BadRequestException('Envie o arquivo no campo "file".');
    return { url: await this.storage.uploadEsgEvidence(file.buffer, file.mimetype, this.tenant()) };
  }

  // ── Validação da gestão ────────────────────────────────────────────────────

  async validations(year: number) {
    return this.prisma.esgValidation.findMany({ where: { referenceYear: year }, orderBy: { validatedAt: 'desc' } });
  }

  async createValidation(dto: ValidationDto, actor: Actor) {
    const approved = dto.approvedTopics ?? [];
    if (approved.length && (await this.prisma.esgTopic.count({ where: { id: { in: approved }, referenceYear: dto.referenceYear } })) !== new Set(approved).size) throw new BadRequestException('Algum tema aprovado não é deste ano.');
    const v = await this.prisma.esgValidation.create({
      data: { referenceYear: dto.referenceYear, responsibleName: dto.responsibleName.trim(), responsibleRole: clean(dto.responsibleRole, 150), decision: dto.decision.trim(), approvedTopics: [...new Set(approved)], validatedByName: await this.actorName(actor) } as never,
    });
    await this.log(actor, 'Validação', v.id, 'REGISTRAR', `${v.responsibleName}: ${approved.length} temas aprovados (${dto.referenceYear})`);
    const suggestions = await this.suggestActions(dto.referenceYear, actor, 'auto').catch(() => ({ created: 0 }));
    return { ...v, suggestionsCreated: suggestions.created };
  }

  // ── Planos de ação ─────────────────────────────────────────────────────────

  async actions(year: number) {
    return this.prisma.esgActionPlan.findMany({ where: { referenceYear: year }, orderBy: [{ status: 'asc' }, { dueDate: 'asc' }], include: { topic: { select: { code: true, name: true } } } });
  }

  private async actionData(dto: ActionPlanPatchDto | ActionPlanDto) {
    const tenantId = this.tenant();
    if (dto.topicId && !(await this.prisma.esgTopic.findFirst({ where: { id: dto.topicId }, select: { id: true } }))) throw new BadRequestException('Tema não encontrado.');
    const urls = dto.evidenceUrls?.map((u) => this.storage.canonicalUrl(u));
    if (urls?.some((u) => !u.includes(`/esg-evidence/${tenantId}/`))) throw new BadRequestException('Anexe as evidências pelo botão de envio.');
    return {
      topicId: dto.topicId === undefined ? undefined : dto.topicId,
      description: dto.description?.trim(),
      objective: dto.objective === undefined ? undefined : clean(dto.objective, 1000),
      goal: dto.goal === undefined ? undefined : clean(dto.goal, 500),
      indicator: dto.indicator === undefined ? undefined : clean(dto.indicator, 500),
      owner: dto.owner === undefined ? undefined : clean(dto.owner, 150),
      dueDate: dto.dueDate === undefined ? undefined : dayDate(dto.dueDate),
      status: dto.status,
      priority: dto.priority,
      opportunity: dto.opportunity === undefined ? undefined : clean(dto.opportunity, 1000),
      evidence: dto.evidence === undefined ? undefined : clean(dto.evidence, 3000),
      evidenceUrls: urls,
      completedAt: dto.status === undefined ? undefined : dto.status === 'CONCLUIDO' ? new Date() : null,
    };
  }

  async createAction(dto: ActionPlanDto, actor: Actor) {
    const a = await this.prisma.esgActionPlan.create({ data: { ...(await this.actionData(dto)), referenceYear: dto.referenceYear } as never });
    await this.log(actor, 'Plano de ação', a.id, 'CRIAR', a.description.slice(0, 200));
    return a;
  }

  async updateAction(id: string, dto: ActionPlanPatchDto, actor: Actor) {
    const a = await this.prisma.esgActionPlan.findFirst({ where: { id } });
    if (!a) throw new NotFoundException('Plano não encontrado.');
    if (dto.status === 'CONCLUIDO' && !clean(dto.evidence ?? a.evidence) && !(dto.evidenceUrls ?? a.evidenceUrls).length) throw new BadRequestException('Para concluir, registre a evidência da execução (texto ou anexo).');
    const data = await this.actionData(dto);
    if (dto.status === undefined || (dto.status === a.status)) delete (data as { completedAt?: unknown }).completedAt;
    const updated = await this.prisma.esgActionPlan.update({ where: { id }, data });
    await this.log(actor, 'Plano de ação', id, 'ALTERAR', `${updated.description.slice(0, 120)} · ${ACTION_STATUSES[updated.status as keyof typeof ACTION_STATUSES] ?? updated.status}`);
    return updated;
  }

  async removeAction(id: string, actor: Actor) {
    const a = await this.prisma.esgActionPlan.findFirst({ where: { id } });
    if (!a) throw new NotFoundException('Plano não encontrado.');
    await this.prisma.esgActionPlan.delete({ where: { id } });
    await this.log(actor, 'Plano de ação', id, 'EXCLUIR', a.description.slice(0, 200));
    return { ok: true };
  }

  /** Um plano (rascunho, status Planejado) para cada tema material do ano que ainda não tem plano. */
  /** Botão "Gerar sugestões": o mesmo que o sistema faz sozinho ao encerrar um questionário ou validar os temas. */
  async actionsFromPriorities(year: number, actor: Actor) {
    return this.suggestActions(year, actor, 'manual');
  }

  /**
   * Sugestões de planos para cada situação do ano: cada tema conforme a consolidação (duas dimensões, impacto,
   * financeira, abaixo do limite, dados insuficientes ou fora da consulta) e cada público consultado sem resposta.
   * Entram como SUGERIDO (aguardam aprovação) e não se repetem: o que já existe — inclusive descartado — não volta.
   */
  async suggestActions(year: number, actor: Actor | null, origin: 'manual' | 'auto') {
    const [res, overview, validations, existing] = await Promise.all([
      this.results(year), this.overview(year), this.validations(year), this.prisma.esgActionPlan.findMany({ where: { referenceYear: year }, select: { topicId: true, description: true } }),
    ]);
    if (!res.topics.length) {
      if (origin === 'auto') return { created: 0, skipped: 0 };
      throw new BadRequestException('Cadastre os temas do ano na Matriz de materialidade antes de gerar sugestões.');
    }
    const approved = new Set(validations[0]?.approvedTopics ?? []);
    const uncovered = new Set(overview.uncoveredTopics.map((t) => t.id));
    const topicMeta = new Map((await this.topics(year)).map((t) => [t.id, t]));
    const list: (Suggestion & { topicId: string | null })[] = [];
    for (const t of res.topics) {
      const meta = topicMeta.get(t.id);
      const topic = { code: t.code, name: t.name, description: meta?.description ?? null, pillar: t.pillar };
      if (uncovered.has(t.id)) {
        list.push({ topicId: t.id, description: `Incluir o tema ${t.code} — ${t.name} no próximo questionário, para os públicos relacionados`, objective: 'Consultar as partes interessadas sobre todos os temas da matriz.', goal: 'Tema avaliado no próximo ciclo', indicator: 'Nº de avaliações válidas do tema', priority: approved.has(t.id) ? 'ALTA' : 'MEDIA', opportunity: `${t.code} — ${t.name}: tema da matriz não contemplado na consulta de ${year}.` });
        continue;
      }
      for (const s of suggestionsForTopic(topic, t, approved.has(t.id))) list.push({ ...s, topicId: t.id });
    }
    // Públicos consultados (em questionário publicado) que ainda não responderam.
    const answered = new Set(overview.participation.map((p) => plainKey(p.group)));
    const surveys = await this.prisma.esgSurvey.findMany({ where: { referenceYear: year, status: { not: 'DRAFT' } }, select: { config: true } });
    const groups = await this.groups();
    const invited = new Map<string, string>();
    for (const sv of surveys) for (const c of included(sv.config)) invited.set(c.groupId, c.label || groups.find((g) => g.id === c.groupId)?.name || '');
    for (const [, name] of invited) {
      if (name && !answered.has(plainKey(name))) list.push({ topicId: null, description: `Engajar o público "${name}" na consulta de materialidade (convite direto, link do público, QR Code e apoio para responder)`, objective: 'Ouvir todas as partes interessadas convidadas.', goal: 'Respostas do público no próximo envio', indicator: 'Nº de respostas do público', priority: 'MEDIA', opportunity: `Público "${name}" convidado e sem respostas em ${year}.` });
    }
    const seen = new Set(existing.map((e) => `${e.topicId ?? ''}|${e.description}`));
    const todo = list.filter((x) => !seen.has(`${x.topicId ?? ''}|${x.description}`));
    if (todo.length) {
      this.tenant();
      await this.prisma.esgActionPlan.createMany({ data: todo.map((x) => ({ topicId: x.topicId, referenceYear: year, description: x.description.slice(0, 2000), objective: x.objective, goal: x.goal, indicator: x.indicator, priority: x.priority, opportunity: x.opportunity.slice(0, 1000), status: 'SUGERIDO', suggested: true })) as never });
    }
    await this.log(actor, 'Plano de ação', null, origin === 'auto' ? 'SUGESTÕES AUTOMÁTICAS' : 'GERAR SUGESTÕES', `${todo.length} sugestão(ões) em ${year} (${list.length - todo.length} já existiam)`);
    return { created: todo.length, skipped: list.length - todo.length };
  }

  // ── Histórico e relatório ──────────────────────────────────────────────────

  async history(limit = 200) {
    return this.prisma.esgAuditLog.findMany({ orderBy: { at: 'desc' }, take: Math.min(Math.max(limit, 1), 1000) });
  }

  /**
   * Dados do relatório de evidências do ano. Os critérios de auditoria só são "Sim" com registro real no sistema
   * (temas, respostas, consultas, validação); nada é declarado concluído sem evidência.
   */
  aiStatus() { return { enabled: this.ai.enabled }; }

  /** Análise por IA dos resultados consolidados do ano: resumo, achados e sugestões (entram como Sugestão, para aprovação). */
  async aiAnalysis(year: number, actor: Actor) {
    const [res, overview, validations, plans] = await Promise.all([
      this.results(year), this.overview(year), this.validations(year), this.prisma.esgActionPlan.findMany({ where: { referenceYear: year }, select: { topicId: true, description: true, status: true } }),
    ]);
    if (!res.topics.length) throw new BadRequestException('Cadastre os temas do ano na Matriz de materialidade antes de pedir a análise.');
    if (!overview.participation.some((p) => p.responses > 0)) throw new BadRequestException(`Ainda não há respostas em ${year} para analisar.`);
    const approved = new Set(validations[0]?.approvedTopics ?? []);
    const data = {
      ano: year,
      criterios: { limiteMaterialidade: res.settings.materialityLimit, minimoRespostasValidas: res.settings.minValidAnswers, faixas: res.settings.bands },
      statusLabels: res.statusLabels,
      temas: res.topics.map((t) => ({ ...(stripIds(t) as object), aprovadoPelaGestao: approved.has(t.id) })),
      participacao: stripIds(overview.participation),
      comparacaoPorPublico: stripIds(overview.groupComparison),
      temasForaDaConsulta: overview.uncoveredTopics.map((t) => `${t.code} — ${t.name}`),
    };
    const byCode = new Map(res.topics.map((t) => [t.code, t.id]));
    const live = plans.filter((x) => x.status !== 'DESCARTADO');
    const out = await this.ai.analyze(actor.id, `Analise a dupla materialidade ${year} (impacto nas pessoas e no meio ambiente × relevância financeira) a partir das notas consolidadas dos temas e das partes interessadas. Aponte os temas que pedem ação, os pontos fortes e as lacunas da consulta, e sugira planos de ação.`, data, [...byCode.keys()], live.map((x) => x.description));
    const seen = new Set(plans.map((x) => x.description.trim().toLowerCase()));
    const todo = out.suggestions.filter((x) => !seen.has(x.description.trim().toLowerCase()));
    if (todo.length) {
      this.tenant();
      await this.prisma.esgActionPlan.createMany({ data: todo.map((x) => ({ topicId: x.ref ? byCode.get(x.ref) ?? null : null, referenceYear: year, description: x.description, objective: x.objective || null, goal: x.goal || null, indicator: x.indicator || null, priority: x.priority, opportunity: `Análise por IA: ${x.situation}`.slice(0, 1000), status: 'SUGERIDO', suggested: true })) as never });
    }
    await this.log(actor, 'Plano de ação', null, 'ANÁLISE POR IA', `Análise de ${year}: ${todo.length} sugestão(ões)`);
    return { summary: out.summary, findings: out.findings, created: todo.length, model: out.model };
  }

  async report(year: number) {
    const [tenant, overview, results, surveys, consultations, validations, actions] = await Promise.all([
      this.prisma.tenant.findFirst({ where: { id: this.tenant() }, select: { name: true, cnpj: true } }),
      this.overview(year),
      this.results(year),
      this.prisma.esgSurvey.findMany({ where: { referenceYear: year }, orderBy: { createdAt: 'asc' }, include: { _count: { select: { responses: true, questions: { where: { active: true } } } } } }),
      this.consultations(year),
      this.validations(year),
      this.actions(year),
    ]);
    // Indicadores por pergunta dos questionários importados (médias sem NA, % de NA, vínculo com a matriz).
    const imported = surveys.filter((s) => s.kind === 'PERGUNTAS').map((s) => s.id);
    const questionStats = imported.length ? await Promise.all(imported.map((id) => this.surveyQuestions(id))) : [];
    const groupNames = new Map((await this.groups()).map((g) => [g.id, g.name]));
    const responses = overview.totals.responses;
    const applied = surveys.filter((s) => s.status !== 'DRAFT');
    const starts = applied.map((s) => s.publishedAt ?? s.startsAt).filter((d): d is Date => !!d).sort((a, b) => a.getTime() - b.getTime());
    const ends = applied.map((s) => s.closedAt ?? s.endsAt).filter((d): d is Date => !!d).sort((a, b) => b.getTime() - a.getTime());
    const validation = validations[0] ?? null;
    const material = results.topics.filter((t) => ['AMBAS', 'IMPACTO', 'FINANCEIRA'].includes(t.status));
    const criteria = [
      { question: 'A organização mapeou sua matriz de materialidade ou dupla materialidade?', answer: results.topics.length > 0 && responses > 0 ? 'Sim' : results.topics.length > 0 ? 'Parcial' : 'Não', evidence: results.topics.length ? `${nOf(results.topics.length, 'tema cadastrado', 'temas cadastrados')} para ${year}; ${nOf(responses, 'resposta consolidada', 'respostas consolidadas')} na matriz de dupla materialidade.` : 'Nenhum tema cadastrado para o ano.' },
      { question: 'Os temas materiais estão formalizados?', answer: validation && validation.approvedTopics.length ? 'Sim' : material.length ? 'Parcial' : 'Não', evidence: validation ? `Validação registrada por ${validation.responsibleName} em ${dayOf(validation.validatedAt)!.split('-').reverse().join('/')}, com ${nOf(validation.approvedTopics.length, 'tema aprovado', 'temas aprovados')}.` : material.length ? `${nOf(material.length, 'tema', 'temas')} acima do limite pela consulta, ainda sem validação formal da gestão.` : 'Sem temas materiais identificados ou validados.' },
      { question: 'Houve envolvimento das partes interessadas?', answer: responses > 0 || consultations.length > 0 ? 'Sim' : 'Não', evidence: responses || consultations.length ? `${nOf(responses, 'resposta', 'respostas')} de ${nOf(overview.totals.groupsConsulted, 'público', 'públicos')} em ${nOf(applied.length, 'questionário', 'questionários')}; ${nOf(consultations.length, 'outro registro', 'outros registros')} de consulta.` : 'Nenhuma resposta ou consulta registrada.' },
      { question: 'Existem evidências da aplicação da metodologia?', answer: applied.length > 0 && responses > 0 ? 'Sim' : 'Não', evidence: applied.length ? `Questionários publicados com link público; respostas com data, horário, identificador e público. Metodologia: limite ${results.settings.materialityLimit}, mínimo de ${nOf(results.settings.minValidAnswers, 'avaliação válida', 'avaliações válidas')}, NA fora das médias.` : 'Nenhum questionário publicado.' },
      { question: 'Os resultados foram avaliados e validados pela organização?', answer: validation ? 'Sim' : 'Não', evidence: validation ? `${validation.responsibleName}${validation.responsibleRole ? ` (${validation.responsibleRole})` : ''}: ${validation.decision}` : 'Validação da gestão ainda não registrada no sistema.' },
    ];
    return {
      organization: tenant ?? null,
      year,
      generatedAt: new Date(),
      period: { from: starts[0] ?? null, to: ends[0] ?? null },
      methodology: results.settings,
      weights: results.weights,
      totals: overview.totals,
      participation: overview.participation,
      surveys: surveys.map((s) => ({
        title: s.title, kind: s.kind, status: s.status, anonymous: s.anonymous, unitName: s.unitName, publishedAt: s.publishedAt, closedAt: s.closedAt, endsAt: s.endsAt, version: s.version,
        responses: s._count.responses, questions: s._count.questions, groups: included(s.config).length,
        groupNames: included(s.config).map((c) => c.label || (groupNames.get(c.groupId) ?? '—')),
      })),
      questions: questionStats.flatMap((q) => q.questions.filter((x) => x.active).map((x) => ({
        survey: q.survey.title, externalId: x.externalId, group: x.groupName, text: x.text, topicCodes: x.topicCodes, linkValidated: x.linkValidated,
        answers: x.answers, impact: x.impact, financial: x.financial,
      }))),
      participationBySurvey: questionStats.map((q) => ({ survey: q.survey.title, sections: q.sections.filter((x) => x.include).map((x) => ({ name: x.name, respondents: x.respondents, questions: x.questions })) })),
      groupComparison: overview.groupComparison,
      uncoveredTopics: overview.uncoveredTopics,
      topics: results.topics,
      priorities: material,
      consultations,
      validations,
      // Sugestões não aprovadas (e descartadas) não são planos: ficam fora do relatório.
      suggestionsPending: actions.filter((a) => a.status === 'SUGERIDO').length,
      actions: actions.filter((a) => a.status !== 'SUGERIDO' && a.status !== 'DESCARTADO').map((a) => ({ ...a, statusLabel: ACTION_STATUSES[a.status as keyof typeof ACTION_STATUSES] ?? a.status })),
      criteria,
      statusLabels: STATUS_LABELS,
      methods: CONSULTATION_METHODS,
    };
  }

  static readonly DAY_MS = DAY_MS;
}
