import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Post } from '@nestjs/common';
import type {
  AreaDto,
  CadencePresetDto as CadencePresetView,
  ProjectDto,
  StarterChoreDto,
  TagDto,
} from '@chores/shared';
import type { AuthContext } from '../../common/auth-context.js';
import { CurrentMember } from '../../common/decorators/current-member.decorator.js';
import {
  CadencePresetDto,
  ImportStarterChoresDto,
  NameDto,
  UpdateAreaDto,
  UpdateCadencePresetDto,
  UpdateProjectDto,
} from './dto/lists.dto.js';
import { ListsService } from './lists.service.js';

@Controller()
export class ListsController {
  constructor(private readonly lists: ListsService) {}

  // -- Areas ----------------------------------------------------------------

  @Get('areas')
  listAreas(@CurrentMember() auth: AuthContext): Promise<AreaDto[]> {
    return this.lists.listAreas(auth.householdId);
  }

  @Post('areas')
  createArea(@CurrentMember() auth: AuthContext, @Body() dto: NameDto): Promise<AreaDto> {
    return this.lists.createArea(auth.householdId, dto.name);
  }

  @Patch('areas/:id')
  updateArea(
    @CurrentMember() auth: AuthContext,
    @Param('id') id: string,
    @Body() dto: UpdateAreaDto,
  ): Promise<AreaDto> {
    return this.lists.updateArea(auth.householdId, id, dto);
  }

  @Delete('areas/:id')
  @HttpCode(204)
  deleteArea(@CurrentMember() auth: AuthContext, @Param('id') id: string): Promise<void> {
    return this.lists.deleteArea(auth.householdId, id);
  }

  // -- Tags -----------------------------------------------------------------

  @Get('tags')
  listTags(@CurrentMember() auth: AuthContext): Promise<TagDto[]> {
    return this.lists.listTags(auth.householdId);
  }

  @Post('tags')
  createTag(@CurrentMember() auth: AuthContext, @Body() dto: NameDto): Promise<TagDto> {
    return this.lists.createTag(auth.householdId, dto.name);
  }

  @Patch('tags/:id')
  updateTag(
    @CurrentMember() auth: AuthContext,
    @Param('id') id: string,
    @Body() dto: NameDto,
  ): Promise<TagDto> {
    return this.lists.updateTag(auth.householdId, id, dto.name);
  }

  @Delete('tags/:id')
  @HttpCode(204)
  deleteTag(@CurrentMember() auth: AuthContext, @Param('id') id: string): Promise<void> {
    return this.lists.deleteTag(auth.householdId, id);
  }

  // -- Interval presets -----------------------------------------------------

  @Get('cadence-presets')
  listPresets(@CurrentMember() auth: AuthContext): Promise<CadencePresetView[]> {
    return this.lists.listPresets(auth.householdId);
  }

  @Post('cadence-presets')
  createPreset(
    @CurrentMember() auth: AuthContext,
    @Body() dto: CadencePresetDto,
  ): Promise<CadencePresetView> {
    return this.lists.createPreset(auth.householdId, dto);
  }

  @Patch('cadence-presets/:id')
  updatePreset(
    @CurrentMember() auth: AuthContext,
    @Param('id') id: string,
    @Body() dto: UpdateCadencePresetDto,
  ): Promise<CadencePresetView> {
    return this.lists.updatePreset(auth.householdId, id, dto);
  }

  @Delete('cadence-presets/:id')
  @HttpCode(204)
  deletePreset(@CurrentMember() auth: AuthContext, @Param('id') id: string): Promise<void> {
    return this.lists.deletePreset(auth.householdId, id);
  }

  // -- Projects -------------------------------------------------------------

  @Get('projects')
  listProjects(@CurrentMember() auth: AuthContext): Promise<ProjectDto[]> {
    return this.lists.listProjects(auth.householdId);
  }

  @Post('projects')
  createProject(@CurrentMember() auth: AuthContext, @Body() dto: NameDto): Promise<ProjectDto> {
    return this.lists.createProject(auth.householdId, dto.name);
  }

  @Patch('projects/:id')
  updateProject(
    @CurrentMember() auth: AuthContext,
    @Param('id') id: string,
    @Body() dto: UpdateProjectDto,
  ): Promise<ProjectDto> {
    return this.lists.updateProject(auth.householdId, id, dto);
  }

  @Delete('projects/:id')
  @HttpCode(204)
  archiveProject(@CurrentMember() auth: AuthContext, @Param('id') id: string): Promise<void> {
    return this.lists.archiveProject(auth.householdId, id);
  }

  // -- Starter chores -------------------------------------------------------

  @Get('starter-chores')
  starterChores(): StarterChoreDto[] {
    return this.lists.starterChores();
  }

  @Post('starter-chores/import')
  importStarterChores(
    @CurrentMember() auth: AuthContext,
    @Body() dto: ImportStarterChoresDto,
  ): Promise<{ created: number }> {
    return this.lists.importStarterChores(auth, dto);
  }
}
