import { Module } from '@nestjs/common';
import { BreathController, BreathDevicesController, MobileBreathController } from './breath.controller';
import { BreathService } from './breath.service';

@Module({
  controllers: [MobileBreathController, BreathController, BreathDevicesController],
  providers: [BreathService],
  exports: [BreathService],
})
export class BreathModule {}
