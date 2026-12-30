import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { ClsServiceManager } from 'nestjs-cls';
import { PrismaService } from '../prisma/prisma.service';
import { JobFunctionDto } from './dto/job-function.dto';
import { cleanFunctionName, functionNameTaken } from './job-function-rules';

const TAKEN = 'Já existe uma função com este nome.';

/** Funções cadastradas pelo gestor. O colaborador guarda o nome em jobTitle; renomear atualiza quem usa. */
@Injectable()
export class JobFunctionService {
  constructor(private readonly prisma: PrismaService) {}

  /** Funções cadastradas, com quantos colaboradores usam cada uma (as fixas ficam na tela). */
  async list() {
    const [items, used] = await Promise.all([
      this.prisma.jobFunction.findMany({ orderBy: { name: 'asc' }, select: { id: true, name: true } }),
      this.prisma.employee.groupBy({ by: ['jobTitle'], _count: { _all: true } }),
    ]);
    const counts = new Map(used.map((row) => [row.jobTitle, row._count._all]));
    return items.map((item) => ({ ...item, employees: counts.get(item.name) ?? 0 }));
  }

  async create(dto: JobFunctionDto) {
    const name = cleanFunctionName(dto.name);
    if (!name) throw new BadRequestException('Informe o nome da função.');
    await this.assertNameFree(name);
    try {
      return await this.prisma.jobFunction.create({ data: { name } as never, select: { id: true, name: true } });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') throw new ConflictException(TAKEN);
      throw error;
    }
  }

  /** Renomeia a função e os colaboradores que a usam, juntos. */
  async rename(id: string, dto: JobFunctionDto) {
    const current = await this.prisma.jobFunction.findFirst({ where: { id }, select: { id: true, name: true } });
    if (!current) throw new NotFoundException('Função não encontrada.');
    const name = cleanFunctionName(dto.name);
    if (!name) throw new BadRequestException('Informe o nome da função.');
    if (name === current.name) return current;
    await this.assertNameFree(name, id);
    try {
      return await this.prisma.$transaction(async (tx) => {
        await tx.employee.updateMany({ where: { jobTitle: current.name }, data: { jobTitle: name } });
        return tx.jobFunction.update({ where: { id }, data: { name }, select: { id: true, name: true } });
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') throw new ConflictException(TAKEN);
      throw error;
    }
  }

  /** Só exclui função sem colaborador: troque a função deles antes. */
  async remove(id: string) {
    const current = await this.prisma.jobFunction.findFirst({ where: { id }, select: { id: true, name: true } });
    if (!current) throw new NotFoundException('Função não encontrada.');
    const inUse = await this.prisma.employee.count({ where: { jobTitle: current.name } });
    if (inUse > 0) {
      throw new ConflictException(`${inUse} ${inUse === 1 ? 'colaborador usa' : 'colaboradores usam'} a função "${current.name}". Troque a função deles antes de excluir.`);
    }
    await this.prisma.jobFunction.delete({ where: { id } });
    return { ok: true };
  }

  private async assertNameFree(name: string, exceptId?: string) {
    const tenantId = ClsServiceManager.getClsService()?.get<string>('tenantId');
    const others = await this.prisma.jobFunction.findMany({ where: tenantId ? { tenantId } : {}, select: { id: true, name: true } });
    if (functionNameTaken(name, others, exceptId)) throw new ConflictException(TAKEN);
  }
}
