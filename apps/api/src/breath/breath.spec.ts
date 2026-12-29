import { describe, expect, it, vi } from 'vitest';
import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { breathState, breathStatus } from './breath-rules';
import { BreathService } from './breath.service';
import type { BreathTestDto } from './breath.dto';

const at = (h: number, m = 0) => new Date(Date.UTC(2026, 11, 29, h, m));
const KEY = 'breath-photos/t1/11111111-1111-4111-8111-111111111111.jpg';

describe('regras do bafômetro', () => {
  it('tolerância zero: qualquer valor acima de 0 reprova; no limite, aprova', () => {
    expect(breathStatus(0, 0)).toBe('APROVADO');
    expect(breathStatus(0.01, 0)).toBe('ACIMA');
    expect(breathStatus(0.04, 0.04)).toBe('APROVADO');
  });

  it('sem teste ou com teste vencido fica pendente; aprovado vale até o fim da validade', () => {
    const ok = [{ status: 'APROVADO', testedAt: at(6) }];
    expect(breathState([], at(7), 12)).toBe('PENDENTE');
    expect(breathState(ok, at(18), 12)).toBe('OK');
    expect(breathState(ok, at(18, 1), 12)).toBe('PENDENTE');
    // Teste feito depois da saída não vale para ela.
    expect(breathState(ok, at(5), 12)).toBe('PENDENTE');
  });

  it('acima do limite bloqueia até um teste aprovado ou a liberação do gestor', () => {
    const over = { status: 'ACIMA', testedAt: at(6) };
    expect(breathState([over], at(7), 12)).toBe('BLOQUEADO');
    expect(breathState([over, { status: 'APROVADO', testedAt: at(6, 20) }], at(7), 12)).toBe('OK');
    expect(breathState([{ ...over, decision: 'LIBERADO', decidedAt: at(6, 30) }], at(7), 12)).toBe('OK');
    // A liberação não cobre um teste reprovado feito depois dela.
    expect(breathState([{ ...over, decision: 'LIBERADO', decidedAt: at(6, 30) }, { status: 'ACIMA', testedAt: at(8) }], at(9), 12)).toBe('BLOQUEADO');
  });

  it('afastado continua bloqueado mesmo com teste novo aprovado', () => {
    const away = { status: 'ACIMA', testedAt: at(6), decision: 'AFASTADO', decidedAt: at(6, 10) };
    expect(breathState([away, { status: 'APROVADO', testedAt: at(7) }], at(8), 12)).toBe('BLOQUEADO');
  });
});

function build(opts: { existing?: unknown; early?: unknown; test?: Record<string, unknown>; employeeId?: string | null; keyOk?: boolean; limit?: number } = {}) {
  const row = { id: 'b1', driverId: 'e2', status: 'ACIMA', resultMgL: 0.2, limitMgL: 0, originalResult: null, testedAt: at(6), createdAt: at(6), decidedAt: null, editedAt: null, driver: { id: 'e2', name: 'João', matricula: null, units: [] }, device: null, ...opts.test };
  const prisma = {
    user: { findFirst: vi.fn().mockResolvedValue({ name: 'Gestora', employeeId: opts.employeeId === undefined ? 'e1' : opts.employeeId }) },
    employee: { findFirst: vi.fn().mockResolvedValue({ id: 'e1' }) },
    tenant: { findUniqueOrThrow: vi.fn().mockResolvedValue({ breathEnabled: true, breathLimit: opts.limit ?? 0, breathValidHours: 12 }) },
    breathDevice: { findFirst: vi.fn().mockResolvedValue({ id: 'd1' }) },
    breathTest: {
      findFirst: vi.fn(({ where }: { where: Record<string, unknown> }) => Promise.resolve(where.clientId ? (opts.existing ?? null) : where.id ? row : (opts.early ?? null))),
      create: vi.fn(({ data }: { data: Record<string, unknown> }) => Promise.resolve({ id: 'b1', ...data })),
      update: vi.fn(({ data }: { data: Record<string, unknown> }) => Promise.resolve({ ...row, ...data })),
    },
  };
  const storage = { isBreathPhotoKey: vi.fn().mockReturnValue(opts.keyOk ?? true) };
  const cls = { get: vi.fn().mockReturnValue('t1') };
  return { service: new BreathService(prisma as never, cls as never, storage as never), prisma };
}
const dto = (extra: Partial<BreathTestDto> = {}): BreathTestDto => ({ clientId: 'c1', deviceId: 'd1', resultMgL: 0, photoKey: KEY, signatureKey: KEY, testedAt: new Date().toISOString(), ...extra });
const user = { id: 'u1' };

describe('BreathService', () => {
  it('a situação é calculada no servidor, com o limite da empresa', async () => {
    const { service, prisma } = build();
    expect(await service.save(dto({ resultMgL: 0.12 }), user)).toMatchObject({ result: 'CREATED', status: 'ACIMA' });
    expect(prisma.breathTest.create.mock.calls[0][0].data).toMatchObject({ driverId: 'e1', limitMgL: 0, resultMgL: 0.12 });
  });

  it('reenvio não duplica; teste de outro motorista é recusado', async () => {
    const mine = build({ existing: { id: 'b1', driverId: 'e1', status: 'APROVADO' } });
    expect(await mine.service.save(dto(), user)).toMatchObject({ result: 'DUPLICATE' });
    expect(mine.prisma.breathTest.create).not.toHaveBeenCalled();
    await expect(build({ existing: { id: 'b1', driverId: 'e9', status: 'APROVADO' } }).service.save(dto(), user)).rejects.toThrow(ForbiddenException);
  });

  it('não realizado guarda o motivo, sem resultado', async () => {
    const { service, prisma } = build();
    await service.save(dto({ reason: 'RECUSA', resultMgL: undefined, photoKey: undefined, deviceId: undefined }), user);
    expect(prisma.breathTest.create.mock.calls[0][0].data).toMatchObject({ status: 'NAO_REALIZADO', reason: 'RECUSA', resultMgL: null, photoKey: null });
  });

  it('recusa: menos de 15 min, foto de fora, data no futuro e login sem colaborador', async () => {
    await expect(build({ early: { id: 'b0' } }).service.save(dto(), user)).rejects.toThrow('Espere 15 minutos');
    await expect(build({ keyOk: false }).service.save(dto(), user)).rejects.toThrow(BadRequestException);
    await expect(build().service.save(dto({ testedAt: new Date(Date.now() + 3_600_000).toISOString() }), user)).rejects.toThrow('futuro');
    await expect(build({ employeeId: null }).service.save(dto(), user)).rejects.toThrow('vinculado');
  });

  it('correção guarda o primeiro valor e recalcula a situação', async () => {
    const { service } = build();
    expect(await service.correct('b1', { resultMgL: 0, note: 'dígito errado' }, 'u1')).toMatchObject({ resultMgL: 0, status: 'APROVADO', originalResult: 0.2, editedByName: 'Gestora' });
    const again = build({ test: { originalResult: 0.5 } });
    expect(await again.service.correct('b1', { resultMgL: 0, note: 'dígito errado' }, 'u1')).toMatchObject({ originalResult: 0.5 });
  });

  it('gestor não decide sobre o próprio teste, nem sobre teste aprovado', async () => {
    const decision = { decision: 'LIBERADO' as const, note: 'novo teste ok' };
    await expect(build({ employeeId: 'e2' }).service.decide('b1', decision, 'u1')).rejects.toThrow('O teste é seu');
    await expect(build({ test: { status: 'APROVADO' } }).service.decide('b1', decision, 'u1')).rejects.toThrow('não precisa');
    expect(await build().service.decide('b1', decision, 'u1')).toMatchObject({ decision: 'LIBERADO', decidedByName: 'Gestora' });
  });
});
