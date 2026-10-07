import { Body, Controller, Get, Put, Query } from '@nestjs/common';
import type {
  AreaViewDto,
  CalendarFeedDto,
  CalendarFilters,
  ChoreDto,
  TagViewDto,
  TodayViewDto,
} from '@chores/shared';
import type { AuthContext } from '../../common/auth-context.js';
import { CurrentMember } from '../../common/decorators/current-member.decorator.js';
import { CalendarFilterDto, CalendarQueryDto, DueSoonQueryDto } from './dto/views.dto.js';
import { ViewsService } from './views.service.js';

@Controller()
export class ViewsController {
  constructor(private readonly views: ViewsService) {}

  @Get('views/today')
  today(@CurrentMember() auth: AuthContext): Promise<TodayViewDto> {
    return this.views.today(auth);
  }

  @Get('views/areas')
  areas(@CurrentMember() auth: AuthContext): Promise<AreaViewDto[]> {
    return this.views.areas(auth);
  }

  @Get('views/tags')
  tags(@CurrentMember() auth: AuthContext, @Query() query: DueSoonQueryDto): Promise<TagViewDto[]> {
    return this.views.tags(auth, query.days);
  }

  @Get('views/as-needed')
  asNeeded(@CurrentMember() auth: AuthContext): Promise<ChoreDto[]> {
    return this.views.asNeeded(auth);
  }

  @Get('calendar')
  calendar(
    @CurrentMember() auth: AuthContext,
    @Query() query: CalendarQueryDto,
  ): Promise<CalendarFeedDto> {
    return this.views.calendar(auth, query);
  }

  @Get('me/calendar-filter')
  getCalendarFilter(@CurrentMember() auth: AuthContext): Promise<CalendarFilters> {
    return this.views.getCalendarFilter(auth);
  }

  @Put('me/calendar-filter')
  saveCalendarFilter(
    @CurrentMember() auth: AuthContext,
    @Body() dto: CalendarFilterDto,
  ): Promise<CalendarFilters> {
    return this.views.saveCalendarFilter(auth, dto);
  }
}
