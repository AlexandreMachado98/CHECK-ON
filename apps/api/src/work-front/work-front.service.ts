import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { CreateWorkFrontDto, UpdateWorkFrontDto } from './dto/work-front.dto';
import { cleanFrontName, nameTaken } from './work-front-rules';

const TAKEN = 'Já existe uma frente de trabalho com este nome neste contrato.';
const INCLUDE_UNIT = { unit: { select: { id: true, name: true, isActive: true } } } as const;

/** Frentes de trabalho: o gestor cadastra por contrato; a lista já vem filtrada pelos contratos de quem pede. */
@Injectable()
export class WorkFrontService {
  constructor(private readonly prisma: PrismaService) {}

  list() {
    return this.prisma.workFront.findMany({ orderBy: [{ isActive: 'desc' }, { name: 'asc' }], include: INCLUDE_UNIT });
  }

  async create(dto: CreateWorkFrontDto) {
    const name = cleanFrontName(dto.name);
    if (!name) throw new BadRequestException('Informe o nome da frente de trabalho.');
    // O contrato precisa existir, estar ativo e ser de quem pede (o filtro por contrato vale na consulta).
    const unit = await this.prisma.unit.findFirst({ where: { id: dto.unitId, isActive: true }, select: { id: true } });
    if (!unit) throw new NotFoundException('Contrato não encontrado.');
    await this.assertNameFree(unit.id, name);
    try {
      return await this.prisma.workFront.create({ data: { unitId: unit.id, name } as never, include: INCLUDE_UNIT });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') throw new ConflictException(TAKEN);
      throw error;
    }
  }

  async update(id: string, dto: UpdateWorkFrontDto) {
    const current = await this.prisma.workFront.findFirst({ where: { id }, select: { id: true, unitId: true } });
    if (!current) throw new NotFoundException('Frente de trabalho não encontrada.');
    const name = dto.name === undefined ? undefined : cleanFrontName(dto.name);
    if (name === '') throw new BadRequestException('Informe o nome da frente de trabalho.');
    if (name !== undefined) await this.assertNameFree(current.unitId, name, id);
    try {
      return await this.prisma.workFront.update({ where: { id }, data: { name, isActive: dto.isActive }, include: INCLUDE_UNIT });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') throw new ConflictException(TAKEN);
      throw error;
    }
  }

  private async assertNameFree(unitId: string, name: string, exceptId?: string) {
    const others = await this.prisma.workFront.findMany({ where: { unitId }, select: { id: true, name: true } });
    if (nameTaken(name, others, exceptId)) throw new ConflictException(TAKEN);
  }
}
