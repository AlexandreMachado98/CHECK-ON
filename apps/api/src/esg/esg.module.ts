import { Module } from '@nestjs/common';
import { EsgController, EsgPublicController } from './esg.controller';
import { EsgService } from './esg.service';

/** Materialidade ESG (dupla materialidade): portal do gestor e questionário pelo link público. */
@Module({ controllers: [EsgController, EsgPublicController], providers: [EsgService] })
export class EsgModule {}
