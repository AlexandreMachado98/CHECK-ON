import { Body, Controller, Delete, Get, Param, ParseUUIDPipe, Patch, Post, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { OPERATION_ROLES, PANEL_ROLES } from '../role/role-definitions';
import { JobFunctionDto } from './dto/job-function.dto';
import { JobFunctionService } from './job-function.service';

/** Funções dos colaboradores: administrador e gestor cadastram, renomeiam e excluem; o supervisor só consulta. */
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(...PANEL_ROLES)
@Controller('job-functions')
export class JobFunctionController {
  constructor(private readonly service: JobFunctionService) {}

  @Get()
  @Roles(...OPERATION_ROLES)
  list() { return this.service.list(); }

  @Post()
  create(@Body() dto: JobFunctionDto) { return this.service.create(dto); }

  @Patch(':id')
  rename(@Param('id', ParseUUIDPipe) id: string, @Body() dto: JobFunctionDto) { return this.service.rename(id, dto); }

  @Delete(':id')
  remove(@Param('id', ParseUUIDPipe) id: string) { return this.service.remove(id); }
}
