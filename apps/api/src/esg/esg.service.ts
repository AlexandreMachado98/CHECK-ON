import { BadRequestException, ConflictException, ForbiddenException, HttpException, HttpStatus, Injectable, NotFoundException } from '@nestjs/common';
import { ClsService } from 'nestjs-cls';
import { createHash, randomBytes } from 'crypto';
import { PrismaService } from '../prisma/prisma.service';
import { RateLimiter } from '../common/rate-limit';
import { StorageService } from '../storage/storage.service';
import {
  ACTION_STATUSES, Band, CONSULTATION_METHODS, DEFAULT_BANDS, DEFAULT_GROUPS, PILLARS, STATUS_LABELS,
  bandsProblem, consolidate, normalizeTopicRow, plainKey, suggestTopics,
} from './esg-rules';
import type {
  ActionPlanDto, ActionPlanPatchDto, ConsultationDto, GroupDto, GroupPatchDto, PublicResponseDto, SettingsDto, SurveyDto, TopicDto, ValidationDto,
} from './esg.dto';

type Actor = { id: string };
type SurveyConfig = { groupId: string; topicIds: string[] }[];

const DAY_MS = 86_400_000;
/** Envio público: tentativas por IP numa janela (proteção contra robôs). */
const PUBLIC_IP_MAX = 30;
const PUBLIC_IP_WINDOW_MS = 60 * 60 * 1000;

const dayDate = (d?: string | null) => (d ? new Date(`${d}T00:00:00Z`) : null);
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
    const answered = await this.prisma.esgAnswer.count({ where: { topicId: id } });
    if (answered) throw new ConflictException('Este tema já foi avaliado em questionários: não pode ser excluído (as respostas são evidência).');
    await this.prisma.esgTopic.delete({ where: { id } });
    await this.log(actor, 'Tema', id, 'EXCLUIR', `${t.code} ${t.name}`);
    return { ok: true };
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
    return summary;
  }

  // ── Questionários ──────────────────────────────────────────────────────────

  async surveys(year?: number) {
    const rows = await this.prisma.esgSurvey.findMany({
      where: year ? { referenceYear: year } : {},
      orderBy: { createdAt: 'desc' },
      include: { _count: { select: { responses: true } } },
    });
    return rows.map(({ _count, ...s }) => ({ ...s, responses: _count.responses }));
  }

  async survey(id: string) {
    const s = await this.prisma.esgSurvey.findFirst({ where: { id }, include: { _count: { select: { responses: true } }, versions: { orderBy: { version: 'desc' }, select: { version: true, createdAt: true } } } });
    if (!s) throw new NotFoundException('Questionário não encontrado.');
    const { _count, ...rest } = s;
    return { ...rest, responses: _count.responses };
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

  private snapshot(s: { title: string; description: string | null; referenceYear: number; unitName: string | null; anonymous: boolean; requireJustification: boolean; requireAllTopics: boolean; startsAt: Date | null; endsAt: Date | null; config: unknown }) {
    return { title: s.title, description: s.description, referenceYear: s.referenceYear, unitName: s.unitName, anonymous: s.anonymous, requireJustification: s.requireJustification, requireAllTopics: s.requireAllTopics, startsAt: s.startsAt, endsAt: s.endsAt, config: s.config };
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
    const config = await this.validConfig(dto.groups, dto.referenceYear);
    if (current.responses > 0 && dto.referenceYear !== current.referenceYear) throw new ConflictException('O questionário já tem respostas: o ano de referência não pode mudar. Duplique para outro ano.');
    const data = this.surveyData(dto, config);
    const newVersion = current.responses > 0 ? current.version + 1 : current.version;
    const updated = await this.prisma.$transaction(async (tx) => {
      if (newVersion !== current.version) {
        // A versão que recebeu as respostas fica guardada antes da mudança.
        await tx.esgSurveyVersion.upsert({ where: { surveyId_version: { surveyId: id, version: current.version } }, create: { surveyId: id, version: current.version, snapshot: this.snapshot(current) as never }, update: {} });
      }
      return tx.esgSurvey.update({ where: { id }, data: { ...data, version: newVersion } as never });
    });
    await this.log(actor, 'Questionário', id, 'ALTERAR', `${updated.title}${newVersion !== current.version ? ` (nova versão ${newVersion})` : ''}`);
    return updated;
  }

  async duplicateSurvey(id: string, actor: Actor) {
    const s = await this.survey(id);
    const copy = await this.prisma.esgSurvey.create({
      data: { ...this.snapshot(s), title: `${s.title} (cópia)`.slice(0, 200), config: s.config as never, publicToken: randomBytes(18).toString('base64url'), createdByName: await this.actorName(actor) } as never,
    });
    await this.log(actor, 'Questionário', copy.id, 'DUPLICAR', `${s.title} → ${copy.title}`);
    return copy;
  }

  async setSurveyStatus(id: string, action: 'publish' | 'close' | 'reopen', actor: Actor) {
    const s = await this.survey(id);
    const config = (s.config as SurveyConfig) ?? [];
    if (action === 'publish' || action === 'reopen') {
      if (!config.length || !config.some((g) => g.topicIds.length)) throw new BadRequestException('Escolha pelo menos um público e os temas dele antes de publicar.');
      if (s.endsAt && s.endsAt < new Date()) throw new BadRequestException('O prazo de encerramento já passou: altere o prazo antes de publicar.');
    }
    const next = action === 'close' ? 'CLOSED' : 'PUBLISHED';
    if (action === 'publish' && s.status !== 'DRAFT') throw new BadRequestException('Só um rascunho pode ser publicado.');
    if (action === 'close' && s.status !== 'PUBLISHED') throw new BadRequestException('Só um questionário publicado pode ser encerrado.');
    if (action === 'reopen' && s.status !== 'CLOSED') throw new BadRequestException('Só um questionário encerrado pode ser reaberto.');
    await this.prisma.$transaction(async (tx) => {
      if (next === 'PUBLISHED') {
        await tx.esgSurveyVersion.upsert({ where: { surveyId_version: { surveyId: id, version: s.version } }, create: { surveyId: id, version: s.version, snapshot: this.snapshot(s) as never }, update: {} });
      }
      await tx.esgSurvey.update({ where: { id }, data: { status: next, ...(next === 'PUBLISHED' ? { publishedAt: s.publishedAt ?? new Date(), closedAt: null } : { closedAt: new Date() }) } });
    });
    await this.log(actor, 'Questionário', id, action === 'publish' ? 'PUBLICAR' : action === 'close' ? 'ENCERRAR' : 'REABRIR', s.title);
    return this.survey(id);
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
    const base = { companyName: s.tenant.name, title: s.title, description: s.description, anonymous: s.anonymous, requireJustification: s.requireJustification, requireAllTopics: s.requireAllTopics, unitName: s.unitName, endsAt: s.endsAt, closed };
    if (closed) return { ...base, groups: [] };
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

  async publicSubmit(token: string, dto: PublicResponseDto, ip: string | undefined) {
    const ipKey = `esg-ip:${ip ?? 'desconhecido'}`;
    if (await this.ipLimiter.isBlocked(ipKey)) throw new HttpException('Muitos envios deste aparelho. Tente de novo mais tarde.', HttpStatus.TOO_MANY_REQUESTS);
    await this.ipLimiter.hit(ipKey);
    // Robôs preenchem o campo escondido: finge que gravou e não grava nada.
    if (dto.website?.trim()) return { ok: true, protocol: randomBytes(4).toString('hex').toUpperCase() };
    const s = await this.publicSurvey(token);
    const closed = this.openProblem(s);
    if (closed) throw new BadRequestException(closed);
    const config = (s.config as SurveyConfig) ?? [];
    const groupCfg = config.find((c) => c.groupId === dto.groupId);
    const group = groupCfg ? await this.prisma.esgStakeholderGroup.findFirst({ where: { tenantId: s.tenantId, id: dto.groupId, active: true } }) : null;
    if (!groupCfg || !group) throw new BadRequestException('Escolha um dos públicos deste questionário.');
    const allowed = new Set(groupCfg.topicIds);
    const answers = dto.answers.filter((a) => allowed.has(a.topicId));
    if (answers.length !== dto.answers.length) throw new BadRequestException('Algum tema não faz parte das perguntas do seu público.');
    if (new Set(answers.map((a) => a.topicId)).size !== answers.length) throw new BadRequestException('Um tema foi respondido duas vezes.');
    if (s.requireAllTopics && answers.length !== allowed.size) throw new BadRequestException('Responda todos os temas (use NA quando não souber avaliar).');
    if (!answers.length) throw new BadRequestException('Avalie pelo menos um tema.');
    if (s.requireJustification && answers.some((a) => (a.impact != null || a.financial != null) && !clean(a.justification))) throw new BadRequestException('Escreva a justificativa de cada tema avaliado.');
    const name = s.anonymous ? null : clean(dto.respondentName, 150);
    const contact = s.anonymous ? null : clean(dto.respondentContact, 150);
    if (!s.anonymous && !name) throw new BadRequestException('Informe o seu nome: este questionário é identificado.');
    // Duplicidade: o mesmo aparelho (hash, sem dado pessoal) e, no identificado, o mesmo nome e contato.
    const deviceHash = createHash('sha256').update(`${s.id}:${dto.deviceId}`).digest('hex');
    if (await this.prisma.esgResponse.count({ where: { tenantId: s.tenantId, surveyId: s.id, deviceHash } })) throw new ConflictException('Este aparelho já enviou resposta para este questionário. Obrigado!');
    if (name && (await this.prisma.esgResponse.count({ where: { tenantId: s.tenantId, surveyId: s.id, respondentName: { equals: name, mode: 'insensitive' }, respondentContact: contact } }))) {
      throw new ConflictException('Já existe uma resposta com este nome e contato. Obrigado!');
    }
    const topics = await this.prisma.esgTopic.findMany({ where: { tenantId: s.tenantId, id: { in: answers.map((a) => a.topicId) } }, select: { id: true, code: true, name: true, pillar: true } });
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
            const t = byId.get(a.topicId)!;
            return { tenantId: s.tenantId, topicId: t.id, topicCode: t.code, topicName: t.name, pillar: t.pillar, impact: a.impact ?? null, financial: a.financial ?? null, justification: clean(a.justification, 1000) };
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
    const [settings, topics, groups, answers] = await Promise.all([
      this.settings(),
      this.topics(year),
      this.groups(),
      this.prisma.esgAnswer.findMany({
        where: { response: { survey: { referenceYear: year }, ...(surveyId ? { surveyId } : {}) } },
        select: { topicId: true, impact: true, financial: true, response: { select: { groupId: true } } },
      }),
    ]);
    const weights = new Map(groups.map((g) => [g.id, g.weight]));
    const stats = consolidate(topics.map((t) => t.id), answers.map((a) => ({ topicId: a.topicId, groupId: a.response.groupId, impact: a.impact, financial: a.financial })), weights, { bands: settings.bands, limit: settings.materialityLimit, minValid: settings.minValidAnswers });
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
    const [res, surveys, prev, responses, groups] = await Promise.all([
      this.results(year),
      this.prisma.esgSurvey.findMany({ where: { referenceYear: year }, select: { id: true, status: true, config: true } }),
      this.results(year - 1).catch(() => null),
      this.prisma.esgResponse.groupBy({ by: ['groupName'], where: { survey: { referenceYear: year } }, _count: { _all: true } }),
      this.groups(),
    ]);
    const topics = res.topics;
    const relevance = (t: (typeof topics)[number]) => Math.max(t.impact.average ?? 0, t.financial.average ?? 0);
    const coverage = groups.map((g) => {
      const ids = new Set(surveys.flatMap((s) => ((s.config as SurveyConfig) ?? []).filter((c) => c.groupId === g.id).flatMap((c) => c.topicIds)));
      return { groupId: g.id, name: g.name, active: g.active, topics: ids.size };
    });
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
      where: { topicId, response: { survey: { referenceYear: year } } },
      orderBy: { response: { submittedAt: 'desc' } },
      take: 500,
      select: { impact: true, financial: true, justification: true, response: { select: { groupName: true, submittedAt: true, survey: { select: { title: true } } } } },
    });
    return { topic: t, answers: answers.map((a) => ({ impact: a.impact, financial: a.financial, justification: a.justification, group: a.response.groupName, survey: a.response.survey.title, submittedAt: a.response.submittedAt })) };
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
    return v;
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
  async actionsFromPriorities(year: number, actor: Actor) {
    const res = await this.results(year);
    const priorities = res.topics.filter((t) => ['AMBAS', 'IMPACTO', 'FINANCEIRA'].includes(t.status));
    if (!priorities.length) throw new BadRequestException('Nenhum tema material com dados suficientes neste ano. Aplique os questionários antes.');
    const existing = new Set((await this.actions(year)).map((a) => a.topicId));
    const todo = priorities.filter((t) => !existing.has(t.id));
    for (const t of todo) {
      await this.prisma.esgActionPlan.create({ data: { topicId: t.id, referenceYear: year, description: `Tratar o tema material ${t.code} — ${t.name} (${STATUS_LABELS[t.status]})`, status: 'PLANEJADO' } as never });
    }
    await this.log(actor, 'Plano de ação', null, 'GERAR', `${todo.length} planos a partir dos temas prioritários (${year})`);
    return { created: todo.length, skipped: priorities.length - todo.length };
  }

  // ── Histórico e relatório ──────────────────────────────────────────────────

  async history(limit = 200) {
    return this.prisma.esgAuditLog.findMany({ orderBy: { at: 'desc' }, take: Math.min(Math.max(limit, 1), 1000) });
  }

  /**
   * Dados do relatório de evidências do ano. Os critérios de auditoria só são "Sim" com registro real no sistema
   * (temas, respostas, consultas, validação); nada é declarado concluído sem evidência.
   */
  async report(year: number) {
    const [tenant, overview, results, surveys, consultations, validations, actions] = await Promise.all([
      this.prisma.tenant.findFirst({ where: { id: this.tenant() }, select: { name: true, cnpj: true } }),
      this.overview(year),
      this.results(year),
      this.prisma.esgSurvey.findMany({ where: { referenceYear: year }, orderBy: { createdAt: 'asc' }, include: { _count: { select: { responses: true } } } }),
      this.consultations(year),
      this.validations(year),
      this.actions(year),
    ]);
    const responses = overview.totals.responses;
    const applied = surveys.filter((s) => s.status !== 'DRAFT');
    const starts = applied.map((s) => s.publishedAt ?? s.startsAt).filter((d): d is Date => !!d).sort((a, b) => a.getTime() - b.getTime());
    const ends = applied.map((s) => s.closedAt ?? s.endsAt).filter((d): d is Date => !!d).sort((a, b) => b.getTime() - a.getTime());
    const validation = validations[0] ?? null;
    const material = results.topics.filter((t) => ['AMBAS', 'IMPACTO', 'FINANCEIRA'].includes(t.status));
    const criteria = [
      { question: 'A organização mapeou sua matriz de materialidade ou dupla materialidade?', answer: results.topics.length > 0 && responses > 0 ? 'Sim' : results.topics.length > 0 ? 'Parcial' : 'Não', evidence: results.topics.length ? `${results.topics.length} temas cadastrados para ${year}; ${responses} respostas consolidadas na matriz de dupla materialidade.` : 'Nenhum tema cadastrado para o ano.' },
      { question: 'Os temas materiais estão formalizados?', answer: validation && validation.approvedTopics.length ? 'Sim' : material.length ? 'Parcial' : 'Não', evidence: validation ? `Validação registrada por ${validation.responsibleName} em ${dayOf(validation.validatedAt)!.split('-').reverse().join('/')}, com ${validation.approvedTopics.length} temas aprovados.` : material.length ? `${material.length} temas acima do limite pela consulta, ainda sem validação formal da gestão.` : 'Sem temas materiais identificados ou validados.' },
      { question: 'Houve envolvimento das partes interessadas?', answer: responses > 0 || consultations.length > 0 ? 'Sim' : 'Não', evidence: responses || consultations.length ? `${responses} respostas de ${overview.totals.groupsConsulted} públicos em ${applied.length} questionários; ${consultations.length} outros registros de consulta.` : 'Nenhuma resposta ou consulta registrada.' },
      { question: 'Existem evidências da aplicação da metodologia?', answer: applied.length > 0 && responses > 0 ? 'Sim' : 'Não', evidence: applied.length ? `Questionários publicados com link público; respostas com data, horário, identificador e público. Metodologia: limite ${results.settings.materialityLimit}, mínimo de ${results.settings.minValidAnswers} avaliações válidas, NA fora das médias.` : 'Nenhum questionário publicado.' },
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
      surveys: surveys.map((s) => ({ title: s.title, status: s.status, anonymous: s.anonymous, unitName: s.unitName, publishedAt: s.publishedAt, closedAt: s.closedAt, endsAt: s.endsAt, version: s.version, responses: s._count.responses, groups: ((s.config as SurveyConfig) ?? []).length })),
      topics: results.topics,
      priorities: material,
      consultations,
      validations,
      actions: actions.map((a) => ({ ...a, statusLabel: ACTION_STATUSES[a.status as keyof typeof ACTION_STATUSES] ?? a.status })),
      criteria,
      statusLabels: STATUS_LABELS,
      methods: CONSULTATION_METHODS,
    };
  }

  static readonly DAY_MS = DAY_MS;
}
