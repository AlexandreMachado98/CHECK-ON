import { Module } from '@nestjs/common';
import { JobFunctionController } from './job-function.controller';
import { JobFunctionService } from './job-function.service';

@Module({
  controllers: [JobFunctionController],
  providers: [JobFunctionService],
})
export class JobFunctionModule {}
