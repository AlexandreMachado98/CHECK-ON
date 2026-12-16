import { Module } from '@nestjs/common';
import { AssignmentController } from './assignment.controller';
import { AssignmentService } from './assignment.service';

/**
 * Escala (assignments). O código fica dividido por responsabilidade:
 * - assignment.dto.ts: validações dos pedidos;
 * - schedule-utils.ts: regras puras (dias, ciclos, conferência das mudanças);
 * - assignment.service.ts: leitura e gravação no banco;
 * - assignment.controller.ts: rotas da API.
 * Este arquivo reexporta tudo, para quem importa de './assignment' continuar funcionando.
 */
export * from './assignment.dto';
export * from './schedule-utils';
export * from './assignment.service';
export * from './assignment.controller';

@Module({ controllers: [AssignmentController], providers: [AssignmentService], exports: [AssignmentService] })
export class AssignmentModule {}
