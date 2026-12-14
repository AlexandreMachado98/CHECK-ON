import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  UseGuards,
} from '@nestjs/common';
import { EmployeeService } from './employee.service';
import { CreateEmployeeDto } from './dto/create-employee.dto';
import { UpdateEmployeeDto } from './dto/update-employee.dto';
import { ImportEmployeesDto } from './dto/import-employees.dto';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { OPERATION_ROLES, PANEL_ROLES } from '../role/role-definitions';

@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(...PANEL_ROLES)
@Controller('employees')
export class EmployeeController {
  constructor(private readonly service: EmployeeService) {}

  @Post()
  create(@Body() createDto: CreateEmployeeDto) { return this.service.create(createDto); }

  /** Importação por planilha: dryRun só confere; sem problemas, grava tudo de uma vez. */
  @Post('import')
  import(@Body() dto: ImportEmployeesDto) { return this.service.importEmployees(dto); }

  @Get()
  @Roles(...OPERATION_ROLES)
  findAll() { return this.service.findAll(); }

  @Get(':id')
  @Roles(...OPERATION_ROLES)
  findOne(@Param('id') id: string) { return this.service.findOne(id); }

  @Patch(':id')
  update(@Param('id') id: string, @Body() updateDto: UpdateEmployeeDto) { return this.service.update(id, updateDto); }

  @Post(':id/badge/rotate-token')
  rotateBadgeToken(@Param('id') id: string) {
    return this.service.rotateBadgeToken(id);
  }

  @Delete(':id')
  remove(@Param('id') id: string) { return this.service.remove(id); }
}
