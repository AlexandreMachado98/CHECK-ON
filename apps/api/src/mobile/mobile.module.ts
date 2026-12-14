import { Module } from '@nestjs/common';
import { MaintenanceModule } from '../maintenance/maintenance.module';
import { AssignmentModule } from '../assignment/assignment';
import { ExtraShiftModule } from '../assignment/extra-shift';
import { MobileController } from './mobile.controller';
import { MobileService } from './mobile.service';
import { AppVersionController, AppVersionService } from './app-version';
import { MyInspectionsController, MyInspectionsService } from './my-inspections';
import { FieldReportsController, FieldReportsService, FuelRecordsController } from './field-reports';
import { TeamController, TeamDriverController, TeamDriverService, TeamService } from './team';
import { ManagerPanelController, ManagerPanelService } from './manager-panel';
import { TodayService } from '../dashboard/today';
import { ExpirationService } from '../expiration/expiration';

@Module({
  imports: [MaintenanceModule, AssignmentModule, ExtraShiftModule],
  controllers: [MobileController, AppVersionController, MyInspectionsController, FieldReportsController, FuelRecordsController, TeamController, TeamDriverController, ManagerPanelController],
  providers: [MobileService, MyInspectionsService, FieldReportsService, TeamService, TeamDriverService, ManagerPanelService, TodayService, ExpirationService, { provide: AppVersionService, useFactory: () => new AppVersionService() }],
})
export class MobileModule {}
