import { ChecklistSignatureService } from './checklist-signature.service';
import { Module } from '@nestjs/common';
import { ChecklistService } from './checklist.service';
import { ChecklistExecutionService } from './checklist-execution.service';
import { ChecklistController } from './checklist.controller';
import { PublicSignatureController } from './public-signature.controller';

@Module({
  controllers: [ChecklistController, PublicSignatureController],
  providers: [ChecklistService, ChecklistExecutionService, ChecklistSignatureService],
  exports: [ChecklistExecutionService, ChecklistService],
})
export class ChecklistModule {}
