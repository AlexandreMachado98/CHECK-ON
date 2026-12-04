import { Module } from '@nestjs/common';
import { MobileController } from './mobile.controller';
import { MobileService } from './mobile.service';
import { AppVersionController, AppVersionService } from './app-version';
import { MyInspectionsController, MyInspectionsService } from './my-inspections';
import { FieldReportsController, FieldReportsService, FuelRecordsController } from './field-reports';

@Module({
  controllers: [MobileController, AppVersionController, MyInspectionsController, FieldReportsController, FuelRecordsController],
  providers: [MobileService, MyInspectionsService, FieldReportsService, { provide: AppVersionService, useFactory: () => new AppVersionService() }],
})
export class MobileModule {}
