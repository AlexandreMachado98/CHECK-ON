import { Module } from '@nestjs/common';
import { MaintenanceModule } from '../maintenance/maintenance.module';
import { AssignmentModule } from '../assignment/assignment';
import { MobileController } from './mobile.controller';
import { MobileService } from './mobile.service';
import { AppVersionController, AppVersionService } from './app-version';
import { MyInspectionsController, MyInspectionsService } from './my-inspections';
import { FieldReportsController, FieldReportsService, FuelRecordsController } from './field-reports';
import { TeamController, TeamService } from './team';

@Module({
  imports: [MaintenanceModule, AssignmentModule],
  controllers: [MobileController, AppVersionController, MyInspectionsController, FieldReportsController, FuelRecordsController, TeamController],
  providers: [MobileService, MyInspectionsService, FieldReportsService, TeamService, { provide: AppVersionService, useFactory: () => new AppVersionService() }],
})
export class MobileModule {}
