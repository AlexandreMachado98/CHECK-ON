import { EsgModule } from './esg/esg.module';
import { CensusModule } from './census/census.module';
import { AiModule } from './ai/ai-analyst';
import { ErrorLogModule } from './error-log/error-log';
import { Module } from '@nestjs/common';
import { APP_INTERCEPTOR } from '@nestjs/core';
import { ClsModule } from 'nestjs-cls';
import { PrismaModule } from './prisma/prisma.module';
import { AuthModule } from './auth/auth.module';
import { TenantAdminModule } from './tenant-admin/tenant-admin.module';
import { UserModule } from './user/user.module';
import { UnitModule } from './unit/unit.module';
import { DepartmentModule } from './department/department.module';
import { EmployeeModule } from './employee/employee.module';
import { FleetModule } from './fleet/fleet.module';
import { MaintenanceModule } from './maintenance/maintenance.module';
import { DrivingModule } from './driving/driving.module';
import { BreathModule } from './breath/breath.module';
import { RouteModule } from './route/route.module';
import { ExpirationModule } from './expiration/expiration';
import { AssignmentModule } from './assignment/assignment';
import { ExtraShiftModule } from './assignment/extra-shift';
import { ReliefModule } from './assignment/relief';
import { WorkFrontModule } from './work-front/work-front.module';
import { JobFunctionModule } from './job-function/job-function.module';
import { SuggestionModule } from './suggestion/suggestion.module';
import { ElectromechanicalModule } from './electromechanical/em.module';
import { RequirementModule } from './requirement/requirement.module';
import { VehicleModule } from './vehicle/vehicle.module';
import { TemplateModule } from './template/template.module';
import { ChecklistModule } from './checklist/checklist.module';
import { NcModule } from './nc/nc.module';
import { DashboardModule } from './dashboard/dashboard.module';
import { StorageModule } from './storage/storage.module';
import { MobileModule } from './mobile/mobile.module';
import { RoleModule } from './role/role.module';
import { CompanyModule } from './company/company.module';
import { MasterModule } from './master/master.module';
import { AppController } from './app.controller';
import { AppService } from './app.service';
import { TenantInterceptor } from './tenant/tenant.interceptor';

@Module({
  imports: [
    ErrorLogModule,
    EsgModule,
    CensusModule,
    AiModule,
    ClsModule.forRoot({
      global: true,
      middleware: { mount: true },
    }),
    PrismaModule,
    AuthModule,
    TenantAdminModule,
    UserModule,
    UnitModule,
    DepartmentModule,
    EmployeeModule,
    FleetModule,
    MaintenanceModule,
    DrivingModule,
    RouteModule,
    BreathModule,
    ExpirationModule,
    AssignmentModule,
    ExtraShiftModule,
    ReliefModule,
    WorkFrontModule,
    JobFunctionModule,
    SuggestionModule,
    ElectromechanicalModule,
    RequirementModule,
    VehicleModule,
    TemplateModule,
    ChecklistModule,
    NcModule, DashboardModule,
    StorageModule,
    MobileModule,
    RoleModule,
    CompanyModule,
    MasterModule,
  ],
  controllers: [AppController],
  providers: [
    AppService,
    {
      provide: APP_INTERCEPTOR,
      useClass: TenantInterceptor,
    },
  ],
})
export class AppModule {}
