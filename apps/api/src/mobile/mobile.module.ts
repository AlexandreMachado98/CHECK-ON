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
import { ManagerActionsController, ManagerActionsService } from './manager-actions';
import { ManagerScheduleController, ManagerScheduleService } from './manager-schedule';
import { ManagerFleetController, ManagerFleetService } from './manager-fleet';
import { ManagerReportsController, ManagerReportsService } from './manager-reports';
import { ManagerInsightsController, ManagerInsightsService } from './manager-insights';
import { DrivingModule } from '../driving/driving.module';
import { ManagerMoreController, ManagerMoreService } from './manager-more';
import { ManagerPeopleController, ManagerPeopleService } from './manager-people';
import { ManagerRoutesController, ManagerRoutesService } from './manager-routes';
import { ManagerFieldController } from './manager-field';
import { SuggestionModule } from '../suggestion/suggestion.module';
import { RouteModule } from '../route/route.module';
import { NcModule } from '../nc/nc.module';
import { VehicleModule } from '../vehicle/vehicle.module';
import { TodayService } from '../dashboard/today';
import { ExpirationService } from '../expiration/expiration';

import { ManagerAdminController, ManagerAdminService } from './manager-admin';
import { UserModule } from '../user/user.module';
import { ElectromechanicalModule } from '../electromechanical/em.module';
import { RoleModule } from '../role/role.module';
import { EmployeeModule } from '../employee/employee.module';
import { BreathModule } from '../breath/breath.module';
import { ChecklistModule } from '../checklist/checklist.module';
@Module({
  imports: [BreathModule, ElectromechanicalModule, UserModule, RoleModule, EmployeeModule, ChecklistModule, MaintenanceModule, AssignmentModule, ExtraShiftModule, NcModule, VehicleModule, DrivingModule, SuggestionModule, RouteModule],
  controllers: [MobileController, AppVersionController, MyInspectionsController, FieldReportsController, FuelRecordsController, TeamController, TeamDriverController, ManagerPanelController, ManagerActionsController, ManagerScheduleController, ManagerFleetController, ManagerReportsController, ManagerInsightsController, ManagerMoreController, ManagerPeopleController, ManagerRoutesController, ManagerFieldController, ManagerAdminController],
  providers: [MobileService, MyInspectionsService, FieldReportsService, TeamService, TeamDriverService, ManagerPanelService, ManagerActionsService, ManagerScheduleService, ManagerFleetService, ManagerReportsService, ManagerInsightsService, ManagerMoreService, ManagerPeopleService, ManagerRoutesService, ManagerAdminService, TodayService, ExpirationService, { provide: AppVersionService, useFactory: () => new AppVersionService() }],
})
export class MobileModule {}
