import { Module } from '@nestjs/common';
import { MaintenanceModule } from '../maintenance/maintenance.module';
import { RequirementController } from './requirement.controller';
import { RequirementService } from './requirement.service';

@Module({
  imports: [MaintenanceModule],
  controllers: [RequirementController],
  providers: [RequirementService],
})
export class RequirementModule {}
