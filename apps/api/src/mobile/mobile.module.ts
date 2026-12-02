import { Module } from '@nestjs/common';
import { MobileController } from './mobile.controller';
import { MobileService } from './mobile.service';
import { AppVersionController, AppVersionService } from './app-version';

@Module({
  controllers: [MobileController, AppVersionController],
  providers: [MobileService, { provide: AppVersionService, useFactory: () => new AppVersionService() }],
})
export class MobileModule {}
