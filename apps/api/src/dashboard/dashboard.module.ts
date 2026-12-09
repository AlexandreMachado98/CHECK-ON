import { Module } from '@nestjs/common';
import { DashboardService } from './dashboard.service';
import { DashboardController } from './dashboard.controller';
import { TodayController, TodayService } from './today';

@Module({
  controllers: [DashboardController, TodayController],
  providers: [DashboardService, TodayService],
})
export class DashboardModule {}
