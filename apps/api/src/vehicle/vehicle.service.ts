import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { ACTIVE_NC_STATUSES, escalateVehicleStatus, vehicleStatusFromActiveNcs } from '../checklist/checklist-rules';
import { effectiveVehicleStatus, emStatus, todayIso } from '../electromechanical/em-rules';
import { autoBlockCriticalNc } from '../company/company-settings';
import { CreateVehicleDto } from './dto/create-vehicle.dto';
import { ImportVehiclesDto } from './dto/import-vehicles.dto';
import { PLATE_PATTERN, normalizePlate } from './plate';
import { UpdateVehicleDto } from './dto/update-vehicle.dto';
import { CorrectMileageDto } from './dto/correct-mileage.dto';

const DOCUMENT_DATES = ['crlvExpiresAt', 'insuranceExpiresAt', 'tachographExpiresAt'] as const;

/** Validades dos documentos: "2027-03-10" vira data (meio-dia UTC, o dia não muda no fuso); vazio apaga. */
export function withDocumentDates<T extends Partial<Record<(typeof DOCUMENT_DATES)[number], string | null>>>(dto: T) {
  const data: Record<string, unknown> = { ...dto };
  for (const field of DOCUMENT_DATES) {
    const value = dto[field];
    if (value === undefined) continue;
    data[field] = value ? new Date(`${value.slice(0, 10)}T12:00:00Z`) : null;
  }
  return data;
}

/** "3 inspeções e 1 abastecimento": o que impede excluir o veículo; vazio se não tem histórico. */
export function historyText(c: { inspections: number; trips: number; fuel: number; ncs: number; maintenance: number; laudos: number; feedback: number; suggestions: number }): string {
  const part = (n: number, one: string, many: string) => (n > 0 ? `${n} ${n === 1 ? one : many}` : '');
  const parts = [
    part(c.inspections, 'inspeção', 'inspeções'),
    part(c.trips, 'destino de rota', 'destinos de rota'),
    part(c.fuel, 'abastecimento', 'abastecimentos'),
    part(c.ncs, 'não conformidade', 'não conformidades'),
    part(c.maintenance, 'manutenção', 'manutenções'),
    part(c.laudos, 'laudo eletromecânico', 'laudos eletromecânicos'),
    part(c.feedback, 'avaliação de passageiro', 'avaliações de passageiros'),
    part(c.suggestions, 'sugestão de passageiro', 'sugestões de passageiros'),
  ].filter(Boolean);
  if (parts.length <= 1) return parts[0] ?? '';
  return `${parts.slice(0, -1).join(', ')} e ${parts[parts.length - 1]}`;
}

@Injectable()
export class VehicleService {
  constructor(private readonly prisma: PrismaService) {}

  async create(createDto: CreateVehicleDto) {
    await this.assertFleet(createDto.fleetId);
    await this.assertPlateAvailable(createDto.plate);
    return this.prisma.vehicle.create({ data: withDocumentDates(createDto) as any });
  }

  /**
   * Importação por planilha. Confere todas as linhas antes de gravar: placa no formato certo e sem
   * repetir (na planilha e no cadastro), frota existente (pelo nome, sem diferenciar maiúsculas) e ano
   * válido. Com qualquer problema, não grava nada e devolve o motivo de cada linha; com dryRun, só
   * confere (é o que a prévia do portal usa). Sem problemas, grava tudo de uma vez.
   */
  async importVehicles(dto: ImportVehiclesDto) {
    const fleets = await this.prisma.fleet.findMany({ where: { isActive: true }, select: { id: true, name: true } });
    const byName = new Map<string, string[]>();
    for (const f of fleets) {
      const key = f.name.trim().toLowerCase();
      byName.set(key, [...(byName.get(key) ?? []), f.id]);
    }
    const plates = dto.rows.map((r) => String(normalizePlate(r.plate ?? '')));
    const existing = new Set(
      (await this.prisma.vehicle.findMany({ where: { plate: { in: plates } }, select: { plate: true } })).map((v) => v.plate),
    );
    const seen = new Map<string, number>();
    const maxYear = new Date().getFullYear() + 1;
    const results = dto.rows.map((row, i) => {
      const line = i + 2; // linha 1 é o cabeçalho da planilha
      const plate = plates[i];
      const errors: string[] = [];
      if (!PLATE_PATTERN.test(plate)) errors.push('placa inválida (use ABC1234 ou ABC1D23)');
      else if (existing.has(plate)) errors.push('placa já cadastrada');
      else if (seen.has(plate)) errors.push(`placa repetida na linha ${seen.get(plate)}`);
      if (PLATE_PATTERN.test(plate) && !seen.has(plate)) seen.set(plate, line);
      const fleetIds = byName.get((row.fleet ?? '').trim().toLowerCase()) ?? [];
      if (!row.fleet?.trim()) errors.push('frota em branco');
      else if (fleetIds.length === 0) errors.push(`frota "${row.fleet.trim()}" não encontrada`);
      else if (fleetIds.length > 1) errors.push(`há mais de uma frota "${row.fleet.trim()}" (renomeie um deles)`);
      let year: number | undefined;
      if (row.year?.trim()) {
        year = Number(row.year.trim());
        if (!Number.isInteger(year) || year < 1950 || year > maxYear) errors.push('ano inválido');
      }
      return {
        line,
        plate,
        ok: errors.length === 0,
        error: errors.join('; ') || undefined,
        data: {
          plate,
          fleetId: fleetIds[0],
          prefix: row.prefix?.trim() || null,
          brand: row.brand?.trim() || null,
          model: row.model?.trim() || null,
          year: year ?? null,
        },
      };
    });
    const invalid = results.filter((r) => !r.ok).length;
    const summary = results.map(({ line, plate, ok, error }) => ({ line, plate, ok, error }));
    if (dto.dryRun || invalid > 0 || results.length === 0) return { created: 0, invalid, results: summary };
    try {
      const { count } = await this.prisma.vehicle.createMany({ data: results.map((r) => r.data) as never });
      return { created: count, invalid: 0, results: summary };
    } catch (error) {
      // Placa cadastrada em outro contrato (fora do que este usuário vê) ou gravada por outra pessoa agora.
      if ((error as { code?: string }).code === 'P2002') {
        throw new ConflictException('Alguma placa da planilha já está cadastrada na empresa (talvez em outro contrato). Nada foi importado.');
      }
      throw error;
    }
  }

  /**
   * Corrige o km do veículo (o único jeito de baixar: inspeção, rota e abastecimento só sobem). Fica registrado quem
   * corrigiu, quando, o km anterior e o motivo.
   */
  async correctMileage(id: string, dto: CorrectMileageDto, userId: string) {
    const note = dto.note?.replace(/\s+/g, ' ').trim() ?? '';
    if (note.length < 5) throw new BadRequestException('Escreva o motivo da correção (pelo menos 5 letras).');
    const vehicle = await this.prisma.vehicle.findFirst({ where: { id }, select: { id: true, mileage: true } });
    if (!vehicle) throw new NotFoundException('Veículo não encontrado.');
    const actor = (await this.prisma.user.findFirst({ where: { id: userId }, select: { name: true } }))?.name ?? null;
    const updated = await this.prisma.vehicle.update({
      where: { id: vehicle.id },
      data: { mileage: dto.km, mileageEditedBy: actor, mileageEditedAt: new Date(), mileageNote: `${note} (antes: ${vehicle.mileage} km)`.slice(0, 400) },
      select: { id: true, mileage: true, mileageEditedBy: true, mileageEditedAt: true, mileageNote: true },
    });
    return updated;
  }

  async findAll() {
    const [vehicles, active] = await Promise.all([
      this.prisma.vehicle.findMany({
        orderBy: { createdAt: 'desc' },
        include: { fleet: { select: { id: true, name: true, unitId: true } } },
      }),
      // NCs ativas por veículo (`_count.ncs`), só desta empresa: o `_count` do Prisma agruparia as NCs
      // de todas as empresas a cada consulta.
      this.prisma.nonConformity.groupBy({
        by: ['vehicleId'],
        where: { status: { in: ACTIVE_NC_STATUSES } },
        _count: { _all: true },
      }),
    ]);
    const byVehicle = new Map(active.map((row) => [row.vehicleId, row._count._all]));
    const today = todayIso();
    return vehicles.map((vehicle) => {
      // Situação mostrada já considera a eletromecânica vencida (bloqueia por cima das NCs).
      const em = emStatus(vehicle.emExpiresAt, vehicle.emReleasedUntil, today);
      return {
        ...vehicle,
        status: effectiveVehicleStatus(vehicle.status, em),
        operationalStatus: vehicle.status,
        electromechanical: em,
        _count: { ncs: byVehicle.get(vehicle.id) ?? 0 },
      };
    });
  }

  async findOne(id: string) {
    const record = await this.prisma.vehicle.findUnique({ where: { id } });
    if (!record) throw new NotFoundException('Registro não encontrado');
    return record;
  }

  async update(id: string, updateDto: UpdateVehicleDto) {
    await this.findOne(id);
    if (updateDto.fleetId) await this.assertFleet(updateDto.fleetId);
    if (updateDto.plate) await this.assertPlateAvailable(updateDto.plate, id);

    if (updateDto.status && updateDto.status !== 'BLOQUEADO') {
      const current = await this.prisma.vehicle.findFirst({ where: { id }, select: { emExpiresAt: true, emReleasedUntil: true } });
      const em = emStatus(current?.emExpiresAt, current?.emReleasedUntil);
      if (em.state === 'VENCIDA') {
        throw new ConflictException('A inspeção eletromecânica deste veículo venceu. Registre a nova inspeção ou libere provisoriamente com justificativa.');
      }
    }
    if (updateDto.status) {
      const activeNcs = await this.prisma.nonConformity.findMany({
        where: { vehicleId: id, status: { in: ACTIVE_NC_STATUSES } },
        select: { severity: true },
      });
      const minimum = vehicleStatusFromActiveNcs(activeNcs.map((nc) => nc.severity), await autoBlockCriticalNc(this.prisma));
      if (escalateVehicleStatus(updateDto.status, minimum) !== updateDto.status) {
        throw new ConflictException(
          minimum === 'BLOQUEADO'
            ? 'Este veículo tem NC crítica ativa. Resolva a NC antes de liberá-lo.'
            : 'Este veículo tem NC ativa. Resolva as NCs antes de liberá-lo.',
        );
      }
    }

    return this.prisma.vehicle.update({ where: { id }, data: withDocumentDates(updateDto) as any });
  }

  /** Placa é única por empresa. A extensão do Prisma limita a busca à empresa de quem está logado. */
  private async assertPlateAvailable(plate: string, exceptId?: string) {
    const existing = await this.prisma.vehicle.findFirst({
      where: { plate, ...(exceptId ? { NOT: { id: exceptId } } : {}) },
      select: { id: true },
    });
    if (existing) throw new ConflictException(`A placa ${plate} já está cadastrada.`);
  }

  /** A frota precisa existir na mesma empresa (o filtro de tenant é aplicado pelo Prisma). */
  private async assertFleet(fleetId: string) {
    const fleet = await this.prisma.fleet.findFirst({ where: { id: fleetId }, select: { id: true } });
    if (!fleet) throw new NotFoundException('Frota não encontrada.');
  }

  /**
   * Exclui o veículo de vez (com a escala e o QR dele). Com histórico (inspeções, rotas, abastecimentos, NCs,
   * manutenções, laudos, avaliações ou sugestões de passageiros), não exclui: o histórico precisa do veículo.
   * Nesse caso, inative, ou exclua antes as inspeções e viagens de teste.
   */
  async remove(id: string) {
    const vehicle = await this.findOne(id);
    const where = { vehicleId: id };
    const [inspections, trips, fuel, ncs, maintenance, laudos, feedback, suggestions] = await Promise.all([
      this.prisma.checklist.count({ where }),
      this.prisma.routeLeg.count({ where }),
      this.prisma.fuelRecord.count({ where }),
      this.prisma.nonConformity.count({ where }),
      this.prisma.maintenanceRecord.count({ where }),
      this.prisma.electromechanicalInspection.count({ where }),
      this.prisma.drivingFeedback.count({ where }),
      this.prisma.suggestion.count({ where }),
    ]);
    const history = historyText({ inspections, trips, fuel, ncs, maintenance, laudos, feedback, suggestions });
    if (history) {
      throw new ConflictException(
        `${vehicle.plate} tem ${history} no histórico. Inative o veículo para manter o histórico, ou exclua antes as inspeções e viagens (se forem de teste).`,
      );
    }
    return this.prisma.vehicle.delete({ where: { id } });
  }
}
