import { Controller, Get, Header, Param, Req } from '@nestjs/common';
import type { Request } from 'express';
import { ChecklistSignatureService } from './checklist-signature.service';

/** Verificação pública da assinatura da conferência (QR Code e código impressos no PDF do checklist). */
@Controller('public/assinaturas')
export class PublicSignatureController {
  constructor(private readonly signatures: ChecklistSignatureService) {}

  @Get(':code')
  @Header('Cache-Control', 'no-store, private')
  @Header('X-Robots-Tag', 'noindex, nofollow, noarchive')
  @Header('Referrer-Policy', 'no-referrer')
  verify(@Param('code') code: string, @Req() req: Request) {
    return this.signatures.verify(code, req.ip);
  }
}
