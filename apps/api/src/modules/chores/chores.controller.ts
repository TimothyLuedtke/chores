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
import type { ChoreDetailDto, ChoreDto, SubtaskDto } from '@chores/shared';
import type { AuthContext } from '../../common/auth-context.js';
import { CurrentMember } from '../../common/decorators/current-member.decorator.js';
import { ChoresService } from './chores.service.js';
import {
  ChoreListQueryDto,
  CreateChoreDto,
  RotationDto,
  SubtaskInputDto,
  SubtaskOrderDto,
  UpdateChoreDto,
  UpdateSubtaskDto,
} from './dto/chores.dto.js';

@Controller()
export class ChoresController {
  constructor(private readonly chores: ChoresService) {}

  @Get('chores')
  list(@CurrentMember() auth: AuthContext, @Query() query: ChoreListQueryDto): Promise<ChoreDto[]> {
    return this.chores.list(auth, query);
  }

  @Post('chores')
  create(@CurrentMember() auth: AuthContext, @Body() dto: CreateChoreDto): Promise<ChoreDetailDto> {
    return this.chores.create(auth, dto);
  }

  @Get('chores/:id')
  get(@CurrentMember() auth: AuthContext, @Param('id') id: string): Promise<ChoreDetailDto> {
    return this.chores.get(auth, id);
  }

  @Patch('chores/:id')
  update(
    @CurrentMember() auth: AuthContext,
    @Param('id') id: string,
    @Body() dto: UpdateChoreDto,
  ): Promise<ChoreDetailDto> {
    return this.chores.update(auth, id, dto);
  }

  @Delete('chores/:id')
  @HttpCode(204)
  archive(@CurrentMember() auth: AuthContext, @Param('id') id: string): Promise<void> {
    return this.chores.archive(auth, id);
  }

  @Put('chores/:id/rotation')
  setRotation(
    @CurrentMember() auth: AuthContext,
    @Param('id') id: string,
    @Body() dto: RotationDto,
  ): Promise<ChoreDetailDto> {
    return this.chores.setRotation(auth, id, dto);
  }

  @Post('chores/:id/subtasks')
  addSubtask(
    @CurrentMember() auth: AuthContext,
    @Param('id') id: string,
    @Body() dto: SubtaskInputDto,
  ): Promise<SubtaskDto> {
    return this.chores.addSubtask(auth, id, dto);
  }

  @Put('chores/:id/subtasks/order')
  reorderSubtasks(
    @CurrentMember() auth: AuthContext,
    @Param('id') id: string,
    @Body() dto: SubtaskOrderDto,
  ): Promise<SubtaskDto[]> {
    return this.chores.reorderSubtasks(auth, id, dto.subtaskIds);
  }

  @Patch('subtasks/:id')
  updateSubtask(
    @CurrentMember() auth: AuthContext,
    @Param('id') id: string,
    @Body() dto: UpdateSubtaskDto,
  ): Promise<SubtaskDto> {
    return this.chores.updateSubtask(auth, id, dto);
  }

  @Delete('subtasks/:id')
  @HttpCode(204)
  deleteSubtask(@CurrentMember() auth: AuthContext, @Param('id') id: string): Promise<void> {
    return this.chores.deleteSubtask(auth, id);
  }

  @Put('subtasks/:id/tick')
  tick(@CurrentMember() auth: AuthContext, @Param('id') id: string): Promise<SubtaskDto> {
    return this.chores.setTick(auth, id, true);
  }

  @Delete('subtasks/:id/tick')
  untick(@CurrentMember() auth: AuthContext, @Param('id') id: string): Promise<SubtaskDto> {
    return this.chores.setTick(auth, id, false);
  }
}
