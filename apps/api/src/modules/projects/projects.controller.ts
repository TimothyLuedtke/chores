import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
  Put,
  Query,
} from '@nestjs/common';
import type {
  ComingUpStepDto,
  ProjectSearchHitDto,
  ToBuyDto,
  ProjectDetailDto,
  ProjectDto,
  ProjectNoteDto,
  ProjectStepDto,
  ProjectSupplyDto,
} from '@chores/shared';
import type { AuthContext } from '../../common/auth-context.js';
import { CurrentMember } from '../../common/decorators/current-member.decorator.js';
import {
  CopyProjectDto,
  CreateProjectDto,
  CreateProjectNoteDto,
  CreateProjectSupplyDto,
  ProjectRelatedDto,
  ProjectSearchQueryDto,
  ProjectStepInputDto,
  ProjectStepOrderDto,
  UpdateProjectDto,
  UpdateProjectNoteDto,
  UpdateProjectStepDto,
  UpdateProjectSupplyDto,
} from './dto/projects.dto.js';
import { ProjectPartsService } from './project-parts.service.js';
import { ProjectSearchService } from './project-search.service.js';
import { ProjectsService } from './projects.service.js';

@Controller()
export class ProjectsController {
  constructor(
    private readonly projects: ProjectsService,
    private readonly parts: ProjectPartsService,
    private readonly searcher: ProjectSearchService,
  ) {}

  /** Search inside every project: names, notes, steps, supplies, and the log. */
  @Get('project-search')
  search(
    @CurrentMember() auth: AuthContext,
    @Query() query: ProjectSearchQueryDto,
  ): Promise<ProjectSearchHitDto[]> {
    return this.searcher.search(auth, query.q);
  }

  // -- Projects -------------------------------------------------------------

  @Get('projects')
  list(@CurrentMember() auth: AuthContext): Promise<ProjectDto[]> {
    return this.projects.list(auth);
  }

  @Post('projects')
  create(
    @CurrentMember() auth: AuthContext,
    @Body() dto: CreateProjectDto,
  ): Promise<ProjectDetailDto> {
    return this.projects.create(auth, dto);
  }

  @Get('projects/:id')
  get(@CurrentMember() auth: AuthContext, @Param('id') id: string): Promise<ProjectDetailDto> {
    return this.projects.get(auth, id);
  }

  @Patch('projects/:id')
  update(
    @CurrentMember() auth: AuthContext,
    @Param('id') id: string,
    @Body() dto: UpdateProjectDto,
  ): Promise<ProjectDetailDto> {
    return this.projects.update(auth, id, dto);
  }

  @Delete('projects/:id')
  @HttpCode(204)
  archive(@CurrentMember() auth: AuthContext, @Param('id') id: string): Promise<void> {
    return this.projects.archive(auth, id);
  }

  /** A copy of the project, and the projects inside it, as a project or a template. */
  @Post('projects/:id/copy')
  copy(
    @CurrentMember() auth: AuthContext,
    @Param('id') id: string,
    @Body() dto: CopyProjectDto,
  ): Promise<ProjectDetailDto> {
    return this.projects.copy(auth, id, dto);
  }

  @Put('projects/:id/related')
  setRelated(
    @CurrentMember() auth: AuthContext,
    @Param('id') id: string,
    @Body() dto: ProjectRelatedDto,
  ): Promise<ProjectDetailDto> {
    return this.projects.setRelated(auth, id, dto.projectIds);
  }

  // -- Steps ----------------------------------------------------------------

  @Post('projects/:id/steps')
  addStep(
    @CurrentMember() auth: AuthContext,
    @Param('id') id: string,
    @Body() dto: ProjectStepInputDto,
  ): Promise<ProjectStepDto> {
    return this.parts.addStep(auth, id, dto);
  }

  @Put('projects/:id/steps/order')
  reorderSteps(
    @CurrentMember() auth: AuthContext,
    @Param('id') id: string,
    @Body() dto: ProjectStepOrderDto,
  ): Promise<ProjectStepDto[]> {
    return this.parts.reorderSteps(auth, id, dto.stepIds);
  }

  /** Late steps and those planned for the coming week, across projects. */
  @Get('project-steps/coming-up')
  comingUp(@CurrentMember() auth: AuthContext): Promise<ComingUpStepDto[]> {
    return this.parts.comingUp(auth);
  }

  @Patch('project-steps/:id')
  updateStep(
    @CurrentMember() auth: AuthContext,
    @Param('id') id: string,
    @Body() dto: UpdateProjectStepDto,
  ): Promise<ProjectStepDto> {
    return this.parts.updateStep(auth, id, dto);
  }

  @Delete('project-steps/:id')
  @HttpCode(204)
  deleteStep(@CurrentMember() auth: AuthContext, @Param('id') id: string): Promise<void> {
    return this.parts.deleteStep(auth, id);
  }

  /** Turns the step into a project of its own, inside the step's project. */
  @Post('project-steps/:id/sub-project')
  makeSubProject(
    @CurrentMember() auth: AuthContext,
    @Param('id') id: string,
  ): Promise<ProjectDetailDto> {
    return this.projects.makeSubProject(auth, id);
  }

  // -- Supplies -------------------------------------------------------------

  @Post('projects/:id/supplies')
  addSupply(
    @CurrentMember() auth: AuthContext,
    @Param('id') id: string,
    @Body() dto: CreateProjectSupplyDto,
  ): Promise<ProjectSupplyDto> {
    return this.parts.addSupply(auth, id, dto);
  }

  /** What is still to get, across projects under way. */
  @Get('project-supplies/to-buy')
  toBuy(@CurrentMember() auth: AuthContext): Promise<ToBuyDto[]> {
    return this.parts.toBuy(auth);
  }

  @Patch('project-supplies/:id')
  updateSupply(
    @CurrentMember() auth: AuthContext,
    @Param('id') id: string,
    @Body() dto: UpdateProjectSupplyDto,
  ): Promise<ProjectSupplyDto> {
    return this.parts.updateSupply(auth, id, dto);
  }

  @Delete('project-supplies/:id')
  @HttpCode(204)
  deleteSupply(@CurrentMember() auth: AuthContext, @Param('id') id: string): Promise<void> {
    return this.parts.deleteSupply(auth, id);
  }

  // -- Log ------------------------------------------------------------------

  @Post('projects/:id/notes')
  addNote(
    @CurrentMember() auth: AuthContext,
    @Param('id') id: string,
    @Body() dto: CreateProjectNoteDto,
  ): Promise<ProjectNoteDto> {
    return this.parts.addNote(auth, id, dto);
  }

  @Patch('project-notes/:id')
  updateNote(
    @CurrentMember() auth: AuthContext,
    @Param('id') id: string,
    @Body() dto: UpdateProjectNoteDto,
  ): Promise<ProjectNoteDto> {
    return this.parts.updateNote(auth, id, dto);
  }

  @Delete('project-notes/:id')
  @HttpCode(204)
  deleteNote(@CurrentMember() auth: AuthContext, @Param('id') id: string): Promise<void> {
    return this.parts.deleteNote(auth, id);
  }
}
