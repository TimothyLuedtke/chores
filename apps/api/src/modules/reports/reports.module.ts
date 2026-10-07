import { Module } from '@nestjs/common';
import { ChoresModule } from '../chores/chores.module.js';
import { ReportsController } from './reports.controller.js';
import { ReportsService } from './reports.service.js';

@Module({
  imports: [ChoresModule],
  controllers: [ReportsController],
  providers: [ReportsService],
})
export class ReportsModule {}
