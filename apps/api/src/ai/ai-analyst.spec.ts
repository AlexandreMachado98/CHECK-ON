import { describe, expect, it, vi } from 'vitest';
import { AiAnalyst } from './ai-analyst';

const prisma = { $queryRaw: vi.fn().mockResolvedValue([]), $executeRaw: vi.fn().mockResolvedValue(1) };

function withReply(message: Record<string, unknown>) {
  process.env.ANTHROPIC_API_KEY = 'teste';
  const ai = new AiAnalyst(prisma as never);
  const stream = vi.fn().mockReturnValue({ finalMessage: () => Promise.resolve({ model: 'claude-opus-5-6', ...message }) });
  (ai as unknown as { client: unknown }).client = { beta: { messages: { stream } } };
  return { ai, stream };
}
const text = (o: unknown) => ({ stop_reason: 'end_turn', content: [{ type: 'text', text: JSON.stringify(o) }] });

describe('AiAnalyst', () => {
  it('sem chave: não liga e explica como configurar', async () => {
    delete process.env.ANTHROPIC_API_KEY; delete process.env.ANTHROPIC_AUTH_TOKEN;
    const ai = new AiAnalyst(prisma as never);
    expect(ai.enabled).toBe(false);
    await expect(ai.analyze('u', 't', {}, [], [])).rejects.toThrow(/ANTHROPIC_API_KEY/);
  });

  it('valida a resposta: ref fora da lista vira null, prioridade inválida vira MEDIA, sugestão sem situação sai', async () => {
    const { ai, stream } = withReply(text({
      summary: 'Resumo.',
      findings: [{ title: 'Inclusão baixa', evidence: 'Índice de 62%' }],
      suggestions: [
        { ref: 'S02', situation: 'Nota 4,5 em impacto', description: 'Direção defensiva', objective: 'o', goal: 'g', indicator: 'i', priority: 'ALTA' },
        { ref: 'X99', situation: 's', description: 'Outra', objective: '', goal: '', indicator: '', priority: 'URGENTE' },
        { ref: null, situation: '', description: 'Sem situação', objective: '', goal: '', indicator: '', priority: 'BAIXA' },
      ],
    }));
    const r = await ai.analyze('u', 'tarefa', { a: 1 }, ['S02'], ['Plano existente']);
    expect(r.suggestions.map((s) => [s.ref, s.priority])).toEqual([['S02', 'ALTA'], [null, 'MEDIA']]);
    expect(r.findings[0].title).toBe('Inclusão baixa');
    const req = stream.mock.calls[0][0];
    expect(req.model).toBe('claude-opus-5-6');
    expect(req.output_config.format.type).toBe('json_schema');
    expect(req.messages[0].content).toContain('Plano existente');
  });

  it('recusa ou resposta incompleta: erro claro, nada é criado', async () => {
    await expect(withReply({ stop_reason: 'refusal', content: [] }).ai.analyze('u', 't', {}, [], [])).rejects.toThrow(/não aceitou/);
    await expect(withReply({ stop_reason: 'max_tokens', content: [] }).ai.analyze('u', 't', {}, [], [])).rejects.toThrow(/incompleta/);
    await expect(withReply({ stop_reason: 'end_turn', content: [{ type: 'text', text: '{oops' }] }).ai.analyze('u', 't', {}, [], [])).rejects.toThrow(/formato inválido/);
  });
});
