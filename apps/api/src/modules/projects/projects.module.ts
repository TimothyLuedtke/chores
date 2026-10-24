import { Module } from '@nestjs/common';
import { TimeModule } from '../time/time.module.js';
import { ProjectPartsService } from './project-parts.service.js';
import { ProjectSearchService } from './project-search.service.js';
import { ProjectsController } from './projects.controller.js';
import { ProjectsService } from './projects.service.js';

@Module({
  imports: [TimeModule],
  controllers: [ProjectsController],
  providers: [ProjectsService, ProjectPartsService, ProjectSearchService],
  exports: [ProjectsService],
})
export class ProjectsModule {}
