import { Module } from '@nestjs/common';
import { ChoreStateService } from './chore-state.service.js';

/** Imported by every module that needs a chore's derived state. */
@Module({
  providers: [ChoreStateService],
  exports: [ChoreStateService],
})
export class ChoreStateModule {}
