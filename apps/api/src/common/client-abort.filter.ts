import { ArgumentsHost, Catch, HttpException, Logger } from '@nestjs/common';
import { BaseExceptionFilter, type HttpAdapterHost } from '@nestjs/core';
import type { ErrorLogService } from '../error-log/error-log';
import type { Request } from 'express';

/**
 * O celular perdeu o sinal no meio do envio (comum no pátio): o upload da foto é interrompido.
 * Não é erro do servidor: o app guarda a foto e tenta de novo. Registrar como ERROR, com o rastro
 * inteiro, enchia o log de falsos alarmes; fica como aviso de uma linha.
 */
export function isClientAbort(error: unknown): boolean {
  return error instanceof Error && (error.message === 'Request aborted' || error.message === 'Request closed');
}

@Catch()
export class ClientAbortFilter extends BaseExceptionFilter {
  private readonly logger = new Logger('Envio');

  /** [errors]: onde registrar os erros inesperados (500) para a tela "Erros do sistema". */
  constructor(adapter?: HttpAdapterHost['httpAdapter'], private readonly errors?: ErrorLogService) {
    super(adapter);
  }

  catch(exception: unknown, host: ArgumentsHost) {
    if (isClientAbort(exception)) {
      const request = host.switchToHttp().getRequest<Request>();
      this.logger.warn(`Envio interrompido pelo aparelho (conexão caiu): ${request.method} ${request.path}`);
      return; // ninguém do outro lado para receber resposta
    }
    // Erro inesperado (não é um aviso como 400/404): registra para o administrador ver.
    const status = exception instanceof HttpException ? exception.getStatus() : 500;
    if (status >= 500 && this.errors) {
      const request = host.switchToHttp().getRequest<Request>();
      const user = request.user as { id?: string; tenantId?: string } | undefined;
      void this.errors.record({
        source: 'API',
        message: exception instanceof Error ? exception.message : String(exception),
        detail: exception instanceof Error ? exception.stack ?? null : null,
        path: request.originalUrl ?? request.path,
        method: request.method,
        status,
        userAgent: request.headers['user-agent'] ?? null,
        tenantId: user?.tenantId ?? null,
        userId: user?.id ?? null,
      });
    }
    super.catch(exception, host);
  }
}
