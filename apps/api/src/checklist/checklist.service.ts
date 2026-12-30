import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { StorageService } from '../storage/storage.service';
import { ACTIVE_NC_STATUSES, vehicleStatusFromActiveNcs } from './checklist-rules';
import { autoBlockCriticalNc } from '../company/company-settings';
import { withAnsweredItem } from './answer-snapshot';
import { ChecklistPageQueryDto, Page, pageArgs } from '../common/pagination';
import { SEARCH_LIMIT, containsPattern, currentTenantId, plain } from '../common/search-sql';
import { Prisma } from '@prisma/client';
import { readableReason } from '../common/submission-issues';

@Injectable()
export class ChecklistService {
  private readonly logger = new Logger('Inspecoes');

  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: StorageService,
  ) {}

  /**
   * Lista leve e paginada para a tela de Inspeções: sem as respostas (que vêm só nos detalhes),
   * com a contagem de itens não conformes. Busca por placa, motorista ou modelo, sem diferenciar maiúsculas.
   */
  async findPage(query: ChecklistPageQueryDto) {
    const { page, pageSize, skip, take } = pageArgs(query);
    const term = query.search?.trim();
    const where: Prisma.ChecklistWhereInput = {
      // "Finalizado" inclui as sincronizadas (como nos relatórios do painel).
      ...(query.status && query.status !== 'ALL' ? { status: query.status === 'COMPLETED' ? { in: ['COMPLETED', 'SYNCED'] } : query.status } : {}),
      ...(term ? { id: { in: await this.searchIds(term) } } : {}),
      ...(query.signature === 'PENDING' ? { status: { in: ['COMPLETED', 'SYNCED'] }, signatures: { none: { revokedAt: null } } } : query.signature === 'SIGNED' ? { signatures: { some: { revokedAt: null } } } : {}),
    };
    const [items, total] = await Promise.all([
      this.prisma.checklist.findMany({
        where,
        orderBy: { startedAt: 'desc' },
        skip,
        take,
        select: {
          id: true,
          status: true,
          startedAt: true,
          completedAt: true,
          syncedAt: true,
          templateName: true,
          formVersion: true,
          template: { select: { id: true, name: true } },
          vehicle: { select: { id: true, plate: true, model: true, brand: true } },
          driver: { select: { id: true, name: true } },
          signatures: { where: { revokedAt: null }, select: { userName: true, role: true, signedAt: true }, orderBy: { signedAt: 'asc' }, take: 2 },
        },
      }),
      this.prisma.checklist.count({ where }),
    ]);
    // Itens não conformes só das inspeções desta página. (O `_count` do Prisma agruparia as respostas
    // de todas as inspeções do banco a cada página: fica lento conforme o histórico cresce.)
    const ncCounts = items.length
      ? await this.prisma.checklistAnswer.groupBy({
          by: ['checklistId'],
          where: { checklistId: { in: items.map((item) => item.id) }, isCompliant: false },
          _count: { _all: true },
        })
      : [];
    const ncByChecklist = new Map(ncCounts.map((row) => [row.checklistId, row._count._all]));
    const result: Page<(typeof items)[number] & { ncCount: number }> = {
      items: items.map((item) => ({ ...item, ncCount: ncByChecklist.get(item.id) ?? 0 })),
      total,
      page,
      pageSize,
    };
    return result;
  }

  /** Inspeções cuja placa, motorista ou modelo contém o termo, sem diferenciar acentos e maiúsculas. */
  private async searchIds(term: string): Promise<string[]> {
    const tenantId = currentTenantId();
    const pattern = containsPattern(term);
    const platePattern = containsPattern(term.replace(/[^a-zA-Z0-9]/g, '') || term);
    // Procura primeiro nas tabelas pequenas (veículos, colaboradores, modelos) e só então nas inspeções
    // por índice; os nomes de modelo gravados na inspeção são comparados uma vez por nome, não por linha.
    // As mais recentes primeiro: com termo muito amplo, o limite corta as antigas.
    const rows = await this.prisma.$queryRaw<{ id: string }[]>`
      SELECT c.id FROM "Checklist" c
      WHERE c."tenantId" = ${tenantId}
        AND (c."vehicleId" IN (SELECT v.id FROM "Vehicle" v WHERE v."tenantId" = ${tenantId} AND ${plain('v."plate"')} LIKE ${platePattern})
          OR c."driverId" IN (SELECT e.id FROM "Employee" e WHERE e."tenantId" = ${tenantId} AND ${plain('e."name"')} LIKE ${pattern})
          OR c."templateId" IN (SELECT t.id FROM "Template" t WHERE t."tenantId" = ${tenantId} AND ${plain('t."name"')} LIKE ${pattern})
          OR c."templateName" IN (
            SELECT n."templateName" FROM (SELECT DISTINCT "templateName" FROM "Checklist" WHERE "tenantId" = ${tenantId}) n
            WHERE ${plain('n."templateName"')} LIKE ${pattern}))
      ORDER BY c."startedAt" DESC
      LIMIT ${SEARCH_LIMIT}`;
    return rows.map((row) => row.id);
  }

  async findOne(id: string) {
    const record = await this.prisma.checklist.findUnique({
      where: { id },
      include: {
        template: true,
        // Frota e contrato: aparecem nos detalhes e no PDF da inspeção.
        vehicle: { include: { fleet: { select: { id: true, name: true, unit: { select: { id: true, name: true, client: true } } } } } },
        driver: true,
        // Na ordem do modelo (seção, depois item): sem isso o banco devolve em qualquer ordem e
        // o detalhe e o PDF da inspeção saíam embaralhados (ex.: item 37 antes do item 1).
        answers: {
          include: { item: true, nonConformity: true },
          orderBy: [{ item: { category: { order: 'asc' } } }, { item: { order: 'asc' } }],
        },
      }
    });
    if (!record) throw new NotFoundException('Registro não encontrado');
    // Correções do motorista (km) e avisos do envio: aparecem no detalhe, com quem e quando.
    const notices = record.clientId
      ? await this.prisma.submissionIssue.findMany({
          where: { clientId: record.clientId, kind: { in: ['KM_INSPECAO', 'CHECKLIST'] } },
          orderBy: { createdAt: 'desc' },
          take: 10,
          select: { kind: true, userName: true, reason: true, createdAt: true },
        })
      : [];
    return { ...record, answers: record.answers.map(withAnsweredItem), notices: notices.map((n) => ({ ...n, reason: readableReason(n.reason) })) };
  }

  /**
   * Exclui a inspeção com as respostas e as NCs abertas por ela (cascata no banco) e apaga do
   * armazenamento as fotos dessas respostas e das tratativas: sem isso elas ficavam na nuvem,
   * acessíveis pelo endereço, sem registro nenhum que as usasse.
   * Se a inspeção tinha NC ativa, a situação do veículo é recalculada (ex.: deixa de ficar bloqueado).
   */
  async remove(id: string) {
    const record = await this.prisma.checklist.findFirst({
      where: { id },
      select: {
        id: true,
        vehicleId: true,
        signatureUrl: true,
        answers: {
          select: {
            photoUrl: true,
            photoUrls: true,
            nonConformity: { select: { status: true, actions: { select: { photoUrls: true } } } },
          },
        },
      },
    });
    if (!record) throw new NotFoundException('Registro não encontrado');

    const photos = [
      ...(record.signatureUrl ? [record.signatureUrl] : []),
      ...record.answers.flatMap((answer) => [
        ...new Set([...(answer.photoUrl ? [answer.photoUrl] : []), ...answer.photoUrls]),
        ...(answer.nonConformity?.actions.flatMap((action) => action.photoUrls) ?? []),
      ]),
    ];
    const hadActiveNc = record.answers.some((answer) => answer.nonConformity && ACTIVE_NC_STATUSES.includes(answer.nonConformity.status));

    const deleted = await this.prisma.$transaction(async (tx) => {
      const removed = await tx.checklist.delete({ where: { id } });
      if (hadActiveNc) {
        const active = await tx.nonConformity.findMany({
          where: { vehicleId: record.vehicleId, status: { in: ACTIVE_NC_STATUSES } },
          select: { severity: true },
        });
        await tx.vehicle.update({
          where: { id: record.vehicleId },
          data: { status: vehicleStatusFromActiveNcs(active.map((nc) => nc.severity), await autoBlockCriticalNc(tx)) },
        });
      }
      return removed;
    });

    // Depois de confirmar a exclusão: uma foto que falhe ao apagar não desfaz nada.
    for (const url of new Set(photos)) {
      await this.storage.deleteFile(url).catch((error: Error) => this.logger.warn(`Foto não apagada (${url}): ${error.message}`));
    }
    return deleted;
  }
}
