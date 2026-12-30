import { BadRequestException, Global, HttpException, HttpStatus, Injectable, Module, ServiceUnavailableException } from '@nestjs/common';
import Anthropic from '@anthropic-ai/sdk';
import { PrismaService } from '../prisma/prisma.service';
import { RateLimiter } from '../common/rate-limit';

export const AI_MODEL = 'claude-opus-5-6';
/** Análises por pessoa por hora (cada uma custa tokens). */
const PER_HOUR = 10;

export type AiPriority = 'ALTA' | 'MEDIA' | 'BAIXA';
export interface AiSuggestion { ref: string | null; situation: string; description: string; objective: string; goal: string; indicator: string; priority: AiPriority }
export interface AiAnalysis { summary: string; findings: { title: string; evidence: string }[]; suggestions: AiSuggestion[]; model: string }

const str = { type: 'string' } as const;
const SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['summary', 'findings', 'suggestions'],
  properties: {
    summary: str,
    findings: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['title', 'evidence'], properties: { title: str, evidence: str } } },
    suggestions: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['ref', 'situation', 'description', 'objective', 'goal', 'indicator', 'priority'],
        properties: {
          ref: { anyOf: [str, { type: 'null' }] },
          situation: str, description: str, objective: str, goal: str, indicator: str,
          priority: { type: 'string', enum: ['ALTA', 'MEDIA', 'BAIXA'] },
        },
      },
    },
  },
};

// Fixo (sem datas nem dados): fica em cache entre as análises.
const SYSTEM = `Você é analista de sustentabilidade (ESG) e de diversidade e inclusão de uma empresa brasileira de transporte e logística (frota, motoristas, passageiros).
Você recebe só resultados CONSOLIDADOS de uma pesquisa interna, em JSON. Não há respostas individuais.

Regras:
- Use apenas os dados recebidos. Não invente números, nomes, normas, pessoas, fatos ou contexto da empresa.
- Valores nulos, "suppressed"/"oculto" ou marcados como insuficientes são DESCONHECIDOS (ocultos para proteger o anonimato): nunca os estime nem tire conclusões deles; quando pesarem na análise, recomende ampliar a participação.
- Cada achado (findings) cita no campo evidence os números exatos que o sustentam.
- Cada sugestão nasce de um achado: em situation diga o dado que a motivou, com o número.
- Sugestões concretas e executáveis pela empresa, com objetivo, meta mensurável e com prazo relativo (ex.: "no próximo ciclo"), indicador de acompanhamento e prioridade (ALTA quando o dado indica risco relevante ou resultado crítico; MEDIA; BAIXA para manutenção e monitoramento).
- Não repita planos que já existem (lista existingPlans) nem sugira algo equivalente.
- Em ref use exatamente um dos valores de allowedRefs (o código do tema ou o nome do indicador) ou null quando a sugestão é geral.
- Entre 3 e 12 sugestões, das mais importantes para as menos.
- Sem nomes de pessoas; não tente identificar quem respondeu.
- Escreva em português do Brasil, claro e direto. summary com no máximo 6 frases.`;

const clip = (v: unknown, n: number) => String(v ?? '').trim().slice(0, n);

@Injectable()
export class AiAnalyst {
  private readonly limiter: RateLimiter;
  private client: Anthropic | null = null;

  constructor(prisma: PrismaService) {
    this.limiter = new RateLimiter(prisma as never, PER_HOUR, 60 * 60 * 1000);
  }

  /** Só liga com a chave da Anthropic configurada no servidor (nunca no navegador). */
  get enabled(): boolean {
    return !!(process.env.ANTHROPIC_API_KEY || process.env.ANTHROPIC_AUTH_TOKEN);
  }

  private api(): Anthropic {
    if (!this.enabled) throw new ServiceUnavailableException('Assistente de análise não configurado: defina ANTHROPIC_API_KEY no servidor da API.');
    // Abaixo do limite de uma função da Vercel (300 s): falha com mensagem clara em vez de ser cortada.
    this.client ??= new Anthropic({ timeout: 240_000, maxRetries: 1 });
    return this.client;
  }

  async analyze(userId: string, task: string, data: unknown, allowedRefs: string[], existingPlans: string[]): Promise<AiAnalysis> {
    const client = this.api();
    const key = `ai-analise:${userId}`;
    if (await this.limiter.isBlocked(key)) throw new HttpException(`Limite de ${PER_HOUR} análises por hora atingido. Tente mais tarde.`, HttpStatus.TOO_MANY_REQUESTS);
    await this.limiter.hit(key);
    const payload = JSON.stringify({ allowedRefs, existingPlans: existingPlans.slice(0, 200), data });
    let msg: Anthropic.Beta.BetaMessage;
    try {
      msg = await client.beta.messages.stream({
        model: AI_MODEL,
        max_tokens: 32000,
        betas: ['server-side-fallback-2026-07-01'],
        fallbacks: 'default',
        output_config: { effort: 'medium', format: { type: 'json_schema', schema: SCHEMA } },
        system: [{ type: 'text', text: SYSTEM, cache_control: { type: 'ephemeral' } }],
        messages: [{ role: 'user', content: `${task}\n\nDados (JSON):\n${payload}` }],
      }).finalMessage();
    } catch (e) {
      if (e instanceof Anthropic.AuthenticationError || e instanceof Anthropic.PermissionDeniedError) throw new ServiceUnavailableException('A chave do assistente de análise foi recusada. Confira ANTHROPIC_API_KEY no servidor.');
      if (e instanceof Anthropic.RateLimitError) throw new HttpException('O serviço de IA está ocupado. Tente de novo em alguns minutos.', HttpStatus.TOO_MANY_REQUESTS);
      if (e instanceof Anthropic.APIError) throw new ServiceUnavailableException('O serviço de IA não respondeu. Tente de novo em alguns minutos.');
      throw new ServiceUnavailableException('Não foi possível falar com o serviço de IA.');
    }
    if (msg.stop_reason !== 'end_turn') {
      throw new ServiceUnavailableException(msg.stop_reason === 'refusal' ? 'O serviço de IA não aceitou fazer esta análise.' : 'A análise veio incompleta. Tente de novo.');
    }
    const text = [...msg.content].reverse().find((b): b is Anthropic.Beta.BetaTextBlock => b.type === 'text')?.text;
    let out: { summary?: unknown; findings?: unknown; suggestions?: unknown };
    try { out = JSON.parse(text ?? ''); } catch { throw new ServiceUnavailableException('A análise veio em formato inválido. Tente de novo.'); }
    const refs = new Set(allowedRefs);
    const priorities = new Set(['ALTA', 'MEDIA', 'BAIXA']);
    const findings = (Array.isArray(out.findings) ? out.findings : []).slice(0, 20).map((f: { title?: unknown; evidence?: unknown }) => ({ title: clip(f.title, 300), evidence: clip(f.evidence, 1000) })).filter((f) => f.title);
    const suggestions = (Array.isArray(out.suggestions) ? out.suggestions : []).slice(0, 12).map((s: Record<string, unknown>) => ({
      ref: typeof s.ref === 'string' && refs.has(s.ref) ? s.ref : null,
      situation: clip(s.situation, 900), description: clip(s.description, 1500), objective: clip(s.objective, 1000),
      goal: clip(s.goal, 500), indicator: clip(s.indicator, 150), priority: (priorities.has(String(s.priority)) ? s.priority : 'MEDIA') as AiPriority,
    })).filter((s) => s.description && s.situation);
    if (!findings.length && !suggestions.length) throw new BadRequestException('A IA não encontrou pontos para analisar nestes dados.');
    return { summary: clip(out.summary, 3000), findings, suggestions, model: msg.model };
  }
}

/** Assistente de análise por IA (Anthropic). Recebe só dados consolidados e devolve sugestões para aprovação. */
@Global()
@Module({ providers: [AiAnalyst], exports: [AiAnalyst] })
export class AiModule {}
