import { HttpException, Logger } from '@nestjs/common';
import type { PrismaService } from '../prisma/prisma.service';

const logger = new Logger('SubmissionIssues');

/** Mensagem legível de uma recusa (as do class-validator vêm em lista). */
export function issueMessage(error: unknown): string {
  if (error instanceof HttpException) {
    const body = error.getResponse() as { message?: string | string[] } | string;
    const message = typeof body === 'string' ? body : body.message;
    return (Array.isArray(message) ? message.join(' ') : message ?? error.message).slice(0, 500);
  }
  return 'Erro desconhecido.';
}

/**
 * Texto do aviso para mostrar ao gestor. Avisos antigos traziam o código interno de cada item que não existia
 * mais no modelo ("O item 85a1... não pertence a este template."), um por item: viram uma frase só, com o que fazer.
 */
export function readableReason(reason: string): string {
  const pattern = /O item [0-9a-f-]{8,} não pertence a este template\.\s*/gi;
  const count = (reason.match(pattern) ?? []).length;
  if (!count) return reason;
  const rest = reason.replace(pattern, '').trim();
  const head = `${count === 1 ? '1 resposta é de um item que não existe mais' : `${count} respostas são de itens que não existem mais`} neste modelo de checklist: o modelo foi alterado depois que o celular o baixou. Peça ao motorista para abrir o aplicativo com internet e refazer a inspeção.`;
  return rest ? `${head} ${rest}` : head;
}

/**
 * Registra um envio do app com problema (recusado ou aceito com aviso) para o Painel do dia. Nunca derruba o envio:
 * se não der para registrar, só fica no log.
 */
export async function recordSubmissionIssue(
  prisma: PrismaService,
  tenantId: string,
  issue: { kind: 'CHECKLIST' | 'ROTA' | 'KM_INSPECAO' | 'ROTA_EDITADA' | 'ROTA_DESCARTADA'; clientId: string; userId?: string; vehicleId?: string | null; reason: string; accepted: boolean },
) {
  try {
    const [user, vehicle] = await Promise.all([
      issue.userId ? prisma.user.findFirst({ where: { id: issue.userId }, select: { name: true } }) : null,
      issue.vehicleId ? prisma.vehicle.findFirst({ where: { id: issue.vehicleId }, select: { plate: true, prefix: true } }) : null,
    ]);
    await prisma.submissionIssue.create({
      data: {
        tenantId,
        kind: issue.kind,
        clientId: issue.clientId,
        userName: user?.name ?? null,
        vehicleLabel: vehicle ? (vehicle.prefix ? `${vehicle.plate} · ${vehicle.prefix}` : vehicle.plate) : null,
        reason: issue.reason.slice(0, 500),
        accepted: issue.accepted,
      },
    });
  } catch (error) {
    logger.warn(`Não foi possível registrar o envio com problema ${issue.clientId}: ${(error as Error).message}`);
  }
}
