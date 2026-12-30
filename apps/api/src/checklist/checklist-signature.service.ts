import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { PrismaService } from '../prisma/prisma.service';
import { StorageService } from '../storage/storage.service';
import { ADMIN_EMPRESA, GESTOR, SUPERVISOR, TST } from '../role/role-definitions';

/** Quem confere (assina) os checklists dos colaboradores: basta um. O registro guarda o perfil de quem assinou. */
export const SIGNER_ROLES = [SUPERVISOR, TST, GESTOR, ADMIN_EMPRESA];
const ROLE_LABEL: Record<string, string> = { [SUPERVISOR]: 'Supervisor', [TST]: 'Técnico de segurança (TST)', [GESTOR]: 'Gestor', [ADMIN_EMPRESA]: 'Administrador da empresa' };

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

@Injectable()
export class ChecklistSignatureService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: StorageService,
  ) {}

  /** Assinatura salva do responsável logado. */
  async mine(userId: string, role: string) {
    const user = await this.prisma.user.findFirst({ where: { id: userId }, select: { signatureUrl: true, signatureUpdatedAt: true } });
    if (!user) throw new NotFoundException('Usuário não encontrado.');
    return { signatureUrl: user.signatureUrl, updatedAt: user.signatureUpdatedAt, canSign: SIGNER_ROLES.includes(role) };
  }

  /** Grava (ou troca) a assinatura do responsável: imagem desenhada na tela ou importada (PNG ou JPEG). */
  async saveMine(user: SignerContext, file?: { buffer: Buffer; mimetype: string }) {
    if (!file?.buffer?.length) throw new BadRequestException('Desenhe a assinatura ou escolha uma imagem PNG ou JPEG.');
    if (!['image/png', 'image/jpeg'].includes(file.mimetype)) throw new BadRequestException('A assinatura precisa ser uma imagem PNG ou JPEG.');
    const url = await this.storage.uploadChecklistPhoto(file.buffer, file.mimetype, user.tenantId);
    await this.prisma.user.update({ where: { id: user.id }, data: { signatureUrl: url, signatureUpdatedAt: new Date() } });
    return { signatureUrl: url, updatedAt: new Date() };
  }

  async removeMine(userId: string) {
    await this.prisma.user.update({ where: { id: userId }, data: { signatureUrl: null, signatureUpdatedAt: null } });
    return { ok: true };
  }

  /**
   * Assina (confere) um checklist concluído com a assinatura salva do responsável.
   * Guarda nome, perfil, data e hora, IP, navegador e o código do conteúdo: se o checklist mudar depois, dá para ver.
   */
  async sign(checklistId: string, signer: SignerContext) {
    if (!SIGNER_ROLES.includes(signer.role)) throw new ForbiddenException('Só Supervisor, Técnico de segurança (TST), gestor ou administrador da empresa assinam a conferência do checklist.');
    const [user, record] = await Promise.all([
      // Perfil real do cadastro: no login o TST vale como Supervisor nas permissões, mas a assinatura registra quem ele é.
      this.prisma.user.findFirst({ where: { id: signer.id }, select: { name: true, signatureUrl: true, role: { select: { name: true } } } }),
      this.prisma.checklist.findFirst({
        where: { id: checklistId },
        select: {
          id: true, status: true, completedAt: true, vehicleId: true, driverId: true, odometerKm: true, signatureUrl: true,
          answers: { select: { itemId: true, isCompliant: true, notApplicable: true, textValue: true, numberValue: true, observations: true, photoUrl: true, photoUrls: true } },
        },
      }),
    ]);
    if (!record) throw new NotFoundException('Inspeção não encontrada.');
    if (!user) throw new NotFoundException('Usuário não encontrado.');
    if (record.status === 'IN_PROGRESS') throw new BadRequestException('A inspeção ainda está em andamento: assine depois que o colaborador concluir.');
    if (!user.signatureUrl) throw new BadRequestException('Cadastre a sua assinatura antes de assinar (desenhe ou importe uma imagem).');
    const existing = await this.prisma.checklistSignature.findFirst({ where: { checklistId, userId: signer.id }, select: { id: true } });
    if (existing) throw new ConflictException('Você já assinou esta inspeção.');
    await this.prisma.checklistSignature.create({
      data: {
        checklistId,
        userId: signer.id,
        userName: user.name,
        role: SIGNER_ROLES.includes(user.role?.name ?? '') ? user.role!.name : signer.role,
        imageUrl: user.signatureUrl,
        contentHash: checklistContentHash(record),
        ip: signer.ip?.slice(0, 64) ?? null,
        userAgent: signer.userAgent?.slice(0, 300) ?? null,
      } as never,
    });
    return this.list(checklistId);
  }

  /** Assinaturas de uma inspeção, com o aviso se o conteúdo mudou depois da assinatura. */
  async list(checklistId: string) {
    const [rows, record] = await Promise.all([
      this.prisma.checklistSignature.findMany({ where: { checklistId }, orderBy: { signedAt: 'asc' } }),
      this.prisma.checklist.findFirst({
        where: { id: checklistId },
        select: {
          id: true, completedAt: true, vehicleId: true, driverId: true, odometerKm: true, signatureUrl: true,
          answers: { select: { itemId: true, isCompliant: true, notApplicable: true, textValue: true, numberValue: true, observations: true, photoUrl: true, photoUrls: true } },
        },
      }),
    ]);
    const current = record ? checklistContentHash(record) : null;
    return rows.map((s) => ({
      id: s.id, userId: s.userId, userName: s.userName, role: s.role, roleLabel: ROLE_LABEL[s.role] ?? s.role,
      imageUrl: s.imageUrl, signedAt: s.signedAt, contentHash: s.contentHash, intact: current === s.contentHash,
    }));
  }
}
