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
