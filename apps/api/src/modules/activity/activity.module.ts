import { Module } from '@nestjs/common';
import { ChoreStateModule } from '../chore-state/chore-state.module.js';
import { ChoresModule } from '../chores/chores.module.js';
import { ActivityController } from './activity.controller.js';
import { ActivityService } from './activity.service.js';

@Module({
  imports: [ChoresModule, ChoreStateModule],
  controllers: [ActivityController],
  providers: [ActivityService],
})
export class ActivityModule {}
