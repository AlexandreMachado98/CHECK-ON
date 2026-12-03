import { Module } from '@nestjs/common';
import { MobileController } from './mobile.controller';
import { MobileService } from './mobile.service';
import { AppVersionController, AppVersionService } from './app-version';
import { MyInspectionsController, MyInspectionsService } from './my-inspections';

@Module({
  controllers: [MobileController, AppVersionController, MyInspectionsController],
  providers: [MobileService, MyInspectionsService, { provide: AppVersionService, useFactory: () => new AppVersionService() }],
})
export class MobileModule {}
