import { BadRequestException, ConflictException, ForbiddenException, HttpException, HttpStatus, Injectable, NotFoundException, UnauthorizedException } from '@nestjs/common';
import * as bcrypt from 'bcrypt';
import { createHash } from 'node:crypto';
import { PrismaService } from '../prisma/prisma.service';
import { ADMIN_EMPRESA, GESTOR, SUPERVISOR, TST } from '../role/role-definitions';
import { RateLimiter } from '../common/rate-limit';
import { SIGNATURE_STATEMENT_V1, checkSeal, newVerificationCode, normalizeVerificationCode, sealKeys, sealSignature, type SealPayload } from './signature-seal';

/** Quem confere (assina) os checklists dos colaboradores: basta um. O registro guarda o perfil de quem assinou. */
export const SIGNER_ROLES = [SUPERVISOR, TST, GESTOR, ADMIN_EMPRESA];
const ROLE_LABEL: Record<string, string> = { [SUPERVISOR]: 'Supervisor', [TST]: 'Técnico de segurança (TST)', [GESTOR]: 'Gestor', [ADMIN_EMPRESA]: 'Administrador da empresa' };
export const METHOD_LABEL: Record<string, string> = { AVANCADA: 'Assinatura eletrônica avançada', IMAGEM: 'Assinatura desenhada (versão anterior)' };

/** Senha errada ao assinar: mesmo bloqueio do login (5 erros seguidos travam a conta por 15 minutos). */
const MAX_FAILED = 5;
/** Excluem a assinatura de outra pessoa (a própria, qualquer um que assina exclui). */
const REVOKE_ANY_ROLES = [GESTOR, ADMIN_EMPRESA];
const LOCK_MINUTES = 15;

export interface SignerContext {
  id: string;
  role: string;
  tenantId: string;
  ip?: string | null;
  userAgent?: string | null;
}

/** Conteúdo do checklist que a assinatura cobre, em ordem fixa (o mesmo checklist gera sempre o mesmo código). */
export function checklistContentHash(record: {
  id: string;
  completedAt: Date | null;
  vehicleId: string;
  driverId: string;
  odometerKm?: number | null;
  signatureUrl?: string | null;
  answers: { itemId: string; isCompliant: boolean; notApplicable: boolean; textValue: string | null; numberValue: number | null; observations: string | null; photoUrl: string | null; photoUrls: string[] }[];
}): string {
  const answers = [...record.answers]
    .sort((a, b) => a.itemId.localeCompare(b.itemId))
    .map((a) => [a.itemId, a.isCompliant, a.notApplicable, a.textValue, a.numberValue, a.observations, a.photoUrl, a.photoUrls]);
  const payload = JSON.stringify([record.id, record.completedAt?.toISOString() ?? null, record.vehicleId, record.driverId, record.odometerKm ?? null, record.signatureUrl ?? null, answers]);
  return createHash('sha256').update(payload).digest('hex');
}

const CONTENT_SELECT = {
  id: true, completedAt: true, vehicleId: true, driverId: true, odometerKm: true, signatureUrl: true,
  answers: { select: { itemId: true, isCompliant: true, notApplicable: true, textValue: true, numberValue: true, observations: true, photoUrl: true, photoUrls: true } },
} as const;

type SignatureRow = {
  id: string; tenantId: string; checklistId: string; userId: string; userName: string; role: string; imageUrl: string | null; method: string;
  code: string | null; email: string | null; contentHash: string; ip: string | null; seal: string | null; sealKeyId: string | null; signedAt: Date;
  revokedAt: Date | null; revokedByName: string | null; revokedReason: string | null;
};

function payloadOf(s: SignatureRow): SealPayload | null {
  if (!s.code) return null;
  return { code: s.code, tenantId: s.tenantId, checklistId: s.checklistId, userId: s.userId, userName: s.userName, role: s.role, email: s.email, contentHash: s.contentHash, signedAt: s.signedAt, ip: s.ip };
}

/** E-mail na página pública: só o começo e o domínio (an***@empresa.com). */
function maskEmail(email: string | null): string | null {
  if (!email) return null;
  const [name, domain] = email.split('@');
  if (!domain) return null;
  return `${name.slice(0, 2)}***@${domain}`;
}

/** Nome do colaborador na página pública: primeiro nome e a inicial do último. */
function shortName(name: string | null | undefined): string | null {
  const parts = (name ?? '').trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return null;
  return parts.length === 1 ? parts[0] : `${parts[0]} ${parts[parts.length - 1][0]}.`;
}

@Injectable()
export class ChecklistSignatureService {
  private readonly publicLimiter: RateLimiter;

  constructor(private readonly prisma: PrismaService) {
    // Página pública de verificação: 60 consultas por IP a cada 10 minutos.
    this.publicLimiter = new RateLimiter(prisma as never, 60, 10 * 60 * 1000);
  }

  /** Dados de quem vai assinar, para a janela de assinatura. */
  async mine(userId: string, role: string) {
    const user = await this.prisma.user.findFirst({ where: { id: userId }, select: { name: true, email: true, role: { select: { name: true } } } });
    if (!user) throw new NotFoundException('Usuário não encontrado.');
    const realRole = SIGNER_ROLES.includes(user.role?.name ?? '') ? user.role!.name : role;
    return { canSign: SIGNER_ROLES.includes(role), name: user.name, email: user.email, role: realRole, roleLabel: ROLE_LABEL[realRole] ?? realRole, statement: SIGNATURE_STATEMENT_V1 };
  }

  /**
   * Assinatura eletrônica avançada da conferência (Lei 14.063/2020, art. 4º, II): a pessoa confirma a senha da conta
   * e aceita a declaração. Fica registrado nome, perfil, e-mail, data e hora, IP, navegador e o código (SHA-256) do
   * conteúdo; a plataforma sela tudo (Ed25519) e gera o código de verificação público.
   */
  async sign(checklistId: string, signer: SignerContext, input: { password?: string; accept?: boolean }) {
    if (!SIGNER_ROLES.includes(signer.role)) throw new ForbiddenException('Só Supervisor, Técnico de segurança (TST), gestor ou administrador da empresa assinam a conferência do checklist.');
    if (!input.accept) throw new BadRequestException('Marque a declaração de que conferiu a inspeção para assinar.');
    if (!input.password) throw new BadRequestException('Digite a senha da sua conta para assinar.');
    const [user, record] = await Promise.all([
      // Perfil real do cadastro: no login o TST vale como Supervisor nas permissões, mas a assinatura registra quem ele é.
      this.prisma.user.findFirst({ where: { id: signer.id }, select: { name: true, email: true, passwordHash: true, failedLoginCount: true, lockedUntil: true, role: { select: { name: true } } } }),
      this.prisma.checklist.findFirst({ where: { id: checklistId }, select: { status: true, ...CONTENT_SELECT } }),
    ]);
    if (!record) throw new NotFoundException('Inspeção não encontrada.');
    if (!user) throw new NotFoundException('Usuário não encontrado.');
    if (record.status === 'IN_PROGRESS') throw new BadRequestException('A inspeção ainda está em andamento: assine depois que o colaborador concluir.');
    await this.confirmPassword(signer.id, user, input.password, 'A assinatura não foi feita.');

    const existing = await this.prisma.checklistSignature.findFirst({ where: { checklistId, userId: signer.id, revokedAt: null }, select: { id: true } });
    if (existing) throw new ConflictException('Você já assinou esta inspeção.');

    const role = SIGNER_ROLES.includes(user.role?.name ?? '') ? user.role!.name : signer.role;
    const payload: SealPayload = {
      code: newVerificationCode(), tenantId: signer.tenantId, checklistId, userId: signer.id, userName: user.name, role,
      email: user.email ?? null, contentHash: checklistContentHash(record), signedAt: new Date(), ip: signer.ip?.slice(0, 64) ?? null,
    };
    const { seal, keyId } = sealSignature(payload);
    await this.prisma.checklistSignature.create({
      data: {
        checklistId, userId: payload.userId, userName: payload.userName, role, method: 'AVANCADA', code: payload.code, email: payload.email,
        contentHash: payload.contentHash, ip: payload.ip, userAgent: signer.userAgent?.slice(0, 300) ?? null, seal, sealKeyId: keyId, signedAt: payload.signedAt,
      } as never,
    });
    return this.list(checklistId);
  }

  /**
   * Senha da conta, conferida na hora de assinar ou de excluir. Errada: 400 (a sessão do portal continua) e conta
   * para o mesmo bloqueio do login.
   */
  private async confirmPassword(userId: string, user: { passwordHash: string; failedLoginCount: number | null; lockedUntil: Date | null }, password: string, notDone: string) {
    if (user.lockedUntil && user.lockedUntil.getTime() > Date.now()) {
      const minutes = Math.ceil((user.lockedUntil.getTime() - Date.now()) / 60000);
      throw new HttpException(`Muitas tentativas com senha errada. Tente de novo em ${minutes} minuto${minutes === 1 ? '' : 's'}.`, HttpStatus.TOO_MANY_REQUESTS);
    }
    if (!(await bcrypt.compare(password, user.passwordHash))) {
      const failures = (user.failedLoginCount ?? 0) + 1;
      await this.prisma.user.update({
        where: { id: userId },
        data: failures >= MAX_FAILED ? { failedLoginCount: 0, lockedUntil: new Date(Date.now() + LOCK_MINUTES * 60_000) } : { failedLoginCount: failures },
      });
      throw new BadRequestException({ statusCode: 400, message: `Senha incorreta. ${notDone}`, code: 'WRONG_PASSWORD' });
    }
    if ((user.failedLoginCount ?? 0) > 0) await this.prisma.user.update({ where: { id: userId }, data: { failedLoginCount: 0 } });
  }

  /**
   * Exclui uma assinatura da conferência: quem assinou exclui a própria; gestor e administrador excluem qualquer uma.
   * Pede a senha e o motivo. O registro fica, marcado como excluído (quem, quando e por quê): a página de verificação
   * passa a mostrar "assinatura excluída" e o checklist volta a aguardar assinatura se não restar outra.
   */
  async revoke(checklistId: string, signatureId: string, actor: SignerContext, input: { password?: string; reason?: string }) {
    if (!SIGNER_ROLES.includes(actor.role)) throw new ForbiddenException('Só quem assina a conferência pode excluir assinaturas.');
    const reason = input.reason?.trim() ?? '';
    if (reason.length < 5) throw new BadRequestException('Escreva o motivo da exclusão (pelo menos 5 caracteres).');
    if (!input.password) throw new BadRequestException('Digite a senha da sua conta para excluir.');
    const [signature, user] = await Promise.all([
      this.prisma.checklistSignature.findFirst({ where: { id: signatureId, checklistId }, select: { id: true, userId: true, revokedAt: true } }),
      this.prisma.user.findFirst({ where: { id: actor.id }, select: { name: true, passwordHash: true, failedLoginCount: true, lockedUntil: true } }),
    ]);
    if (!signature) throw new NotFoundException('Assinatura não encontrada.');
    if (!user) throw new NotFoundException('Usuário não encontrado.');
    if (signature.revokedAt) throw new ConflictException('Esta assinatura já foi excluída.');
    if (signature.userId !== actor.id && !REVOKE_ANY_ROLES.includes(actor.role)) {
      throw new ForbiddenException('Você só pode excluir a sua própria assinatura. A de outra pessoa, só o gestor ou o administrador.');
    }
    await this.confirmPassword(actor.id, user, input.password, 'A assinatura não foi excluída.');
    await this.prisma.checklistSignature.update({
      where: { id: signature.id },
      data: { revokedAt: new Date(), revokedById: actor.id, revokedByName: user.name, revokedReason: reason.slice(0, 300) } as never,
    });
    return this.list(checklistId);
  }

  /** Assinaturas de uma inspeção, com o aviso se o conteúdo mudou depois da assinatura e a situação do selo. */
  async list(checklistId: string) {
    const [rows, record] = await Promise.all([
      this.prisma.checklistSignature.findMany({ where: { checklistId }, orderBy: { signedAt: 'asc' } }) as Promise<SignatureRow[]>,
      this.prisma.checklist.findFirst({ where: { id: checklistId }, select: CONTENT_SELECT }),
    ]);
    const current = record ? checklistContentHash(record) : null;
    return rows.map((s) => {
      const payload = payloadOf(s);
      return {
        id: s.id, userId: s.userId, userName: s.userName, role: s.role, roleLabel: ROLE_LABEL[s.role] ?? s.role,
        method: s.method, methodLabel: METHOD_LABEL[s.method] ?? s.method, code: s.code, email: s.email,
        imageUrl: s.imageUrl, signedAt: s.signedAt, contentHash: s.contentHash, intact: current === s.contentHash,
        seal: payload ? checkSeal(payload, s.seal, s.sealKeyId) : null,
        revokedAt: s.revokedAt ?? null, revokedByName: s.revokedByName ?? null, revokedReason: s.revokedReason ?? null,
      };
    });
  }

  /**
   * Página pública de verificação (/assinatura/<código>): quem tem o PDF confere se a assinatura existe, se o selo
   * da plataforma confere e se o checklist continua igual ao assinado. Mostra o mínimo: nada de IP nem e-mail inteiro.
   */
  async verify(rawCode: string, ip?: string) {
    if (ip && (await this.publicLimiter.isBlocked(`sig-verify:${ip}`))) throw new HttpException('Muitas consultas a partir desta rede. Aguarde alguns minutos.', HttpStatus.TOO_MANY_REQUESTS);
    if (ip) await this.publicLimiter.hit(`sig-verify:${ip}`);
    const code = normalizeVerificationCode(rawCode);
    const notFound = new NotFoundException('Assinatura não encontrada. Confira o código (16 letras e números, como no PDF).');
    if (!code) throw notFound;
    // Sem empresa no contexto: a busca é pelo código, que é único e não dá para adivinhar.
    const s = (await this.prisma.checklistSignature.findUnique({ where: { code } })) as SignatureRow | null;
    if (!s) throw notFound;
    const [checklist, others, tenant] = await Promise.all([
      this.prisma.checklist.findFirst({
        where: { id: s.checklistId, tenantId: s.tenantId },
        select: {
          ...CONTENT_SELECT, status: true, startedAt: true,
          vehicle: { select: { plate: true, prefix: true } }, driver: { select: { name: true } }, template: { select: { name: true } },
        },
      }),
      this.prisma.checklistSignature.findMany({ where: { checklistId: s.checklistId, tenantId: s.tenantId }, orderBy: { signedAt: 'asc' }, select: { userName: true, role: true, method: true, signedAt: true, code: true, revokedAt: true } }),
      this.prisma.tenant.findFirst({ where: { id: s.tenantId }, select: { name: true } }),
    ]);
    const payload = payloadOf(s)!;
    const seal = checkSeal(payload, s.seal, s.sealKeyId);
    const intact = checklist ? checklistContentHash(checklist) === s.contentHash : false;
    return {
      code: s.code,
      status: seal === 'INVALIDO' ? 'INVALIDA' : s.revokedAt ? 'REVOGADA' : !checklist ? 'EXCLUIDA' : !intact ? 'ALTERADA' : seal === 'CHAVE_ANTERIOR' ? 'CHAVE_ANTERIOR' : 'VALIDA',
      revoked: s.revokedAt ? { at: s.revokedAt, byName: s.revokedByName, reason: s.revokedReason } : null,
      seal, intact, deleted: !checklist,
      signer: { name: s.userName, role: s.role, roleLabel: ROLE_LABEL[s.role] ?? s.role, email: maskEmail(s.email) },
      signedAt: s.signedAt, method: s.method, methodLabel: METHOD_LABEL[s.method] ?? s.method, authentication: 'Senha da conta no CHECK-ON',
      contentHash: s.contentHash,
      companyName: tenant?.name ?? null,
      checklist: checklist ? {
        completedAt: checklist.completedAt, vehicle: [checklist.vehicle?.prefix, checklist.vehicle?.plate].filter(Boolean).join(' · ') || null,
        templateName: checklist.template?.name ?? null, driverName: shortName(checklist.driver?.name),
      } : null,
      signatures: others.map((o) => ({ userName: o.userName, roleLabel: ROLE_LABEL[o.role] ?? o.role, method: o.method, signedAt: o.signedAt, current: o.code === s.code, revoked: !!o.revokedAt })),
      sealKey: { id: s.sealKeyId, algorithm: 'Ed25519', publicKey: sealKeys().publicKeyBase64 },
      verifiedAt: new Date().toISOString(),
    };
  }
}
