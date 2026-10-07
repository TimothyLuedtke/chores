import { Module } from '@nestjs/common';
import { ChoresModule } from '../chores/chores.module.js';
import { ViewsController } from './views.controller.js';
import { ViewsService } from './views.service.js';

@Module({
  imports: [ChoresModule],
  controllers: [ViewsController],
  providers: [ViewsService],
})
export class ViewsModule {}
