import { Module } from '@nestjs/common';
import { ChoreStateModule } from '../chore-state/chore-state.module.js';
import { ChoresController } from './chores.controller.js';
import { ChoresService } from './chores.service.js';

@Module({
  imports: [ChoreStateModule],
  controllers: [ChoresController],
  providers: [ChoresService],
  exports: [ChoresService],
})
export class ChoresModule {}
