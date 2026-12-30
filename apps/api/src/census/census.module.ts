import { Module } from '@nestjs/common';
import { CensusController, CensusPublicController } from './census.controller';
import { CensusService } from './census.service';

/** Censo de Diversidade e Inclusão (anônimo), integrado ao módulo ESG. */
@Module({ controllers: [CensusController, CensusPublicController], providers: [CensusService] })
export class CensusModule {}
