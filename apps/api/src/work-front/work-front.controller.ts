import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { OPERATION_ROLES, PANEL_ROLES } from '../role/role-definitions';
import { CreateWorkFrontDto, UpdateWorkFrontDto } from './dto/work-front.dto';
import { WorkFrontService } from './work-front.service';

/** Frentes de trabalho: o gestor e o administrador cadastram e desativam; o supervisor só consulta. */
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(...PANEL_ROLES)
@Controller('work-fronts')
export class WorkFrontController {
  constructor(private readonly service: WorkFrontService) {}

  @Get()
  @Roles(...OPERATION_ROLES)
  list() { return this.service.list(); }

  @Post()
  create(@Body() dto: CreateWorkFrontDto) { return this.service.create(dto); }

  @Patch(':id')
  update(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateWorkFrontDto) { return this.service.update(id, dto); }
}
