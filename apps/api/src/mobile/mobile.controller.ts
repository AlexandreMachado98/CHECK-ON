import { Controller, Get, Param, Req, UseGuards } from '@nestjs/common';
import type { Request } from 'express';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { MobileService } from './mobile.service';

/** Mesmos perfis que podem enviar checklists (POST /checklists/submit). */
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('ADMIN_EMPRESA', 'GESTOR', 'SUPERVISOR', 'MOTORISTA')
@Controller('mobile')
export class MobileController {
  constructor(private readonly service: MobileService) {}

  @Get('bootstrap')
  bootstrap(@Req() req: Request) {
    return this.service.bootstrap((req.user as { id?: string } | undefined)?.id);
  }

  @Get('vehicles/by-qr/:qrCode')
  findVehicleByQrCode(@Param('qrCode') qrCode: string) {
    return this.service.findVehicleByQrCode(qrCode);
  }

  @Get('vehicles/:id/ncs')
  findVehicleOpenNcs(@Param('id') id: string) {
    return this.service.findVehicleOpenNcs(id);
  }
}
