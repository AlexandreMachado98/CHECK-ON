import { Module } from '@nestjs/common';
import { WorkFrontController } from './work-front.controller';
import { WorkFrontService } from './work-front.service';

@Module({
  controllers: [WorkFrontController],
  providers: [WorkFrontService],
})
export class WorkFrontModule {}
