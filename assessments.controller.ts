import { Body, Controller, Get, Param, Post, Put, Query } from '@nestjs/common';
import { Actor, CurrentActor, RequirePermissions } from '../../common/decorators';
import { Perm } from '../../common/permissions';
import { AssessmentsService } from './assessments.service';
import { CreateAssessmentDto, EnterMarksDto, ReopenDto } from './dto';

@Controller('assessments')
export class AssessmentsController {
  constructor(private readonly assessments: AssessmentsService) {}

  @Get()
  @RequirePermissions(Perm.marks.view)
  list(
    @CurrentActor() actor: Actor,
    @Query('classId') classId?: string,
    @Query('learningAreaId') learningAreaId?: string,
    @Query('termId') termId?: string,
  ) {
    return this.assessments.list(actor, { classId, learningAreaId, termId });
  }

  @Post()
  @RequirePermissions(Perm.marks.setup)
  create(@CurrentActor() actor: Actor, @Body() dto: CreateAssessmentDto) {
    return this.assessments.create(actor, dto);
  }

  @Get(':id')
  @RequirePermissions(Perm.marks.view)
  detail(@CurrentActor() actor: Actor, @Param('id') id: string) {
    return this.assessments.detail(actor, id);
  }

  @Put(':id/marks')
  @RequirePermissions(Perm.marks.edit)
  enter(@CurrentActor() actor: Actor, @Param('id') id: string, @Body() dto: EnterMarksDto) {
    return this.assessments.enterMarks(actor, id, dto.entries);
  }

  @Post(':id/moderate')
  @RequirePermissions(Perm.marks.moderate)
  moderate(@CurrentActor() actor: Actor, @Param('id') id: string) {
    return this.assessments.moderate(actor, id);
  }

  @Post(':id/lock')
  @RequirePermissions(Perm.marks.lock)
  lock(@CurrentActor() actor: Actor, @Param('id') id: string) {
    return this.assessments.lock(actor, id);
  }

  @Post(':id/reopen')
  @RequirePermissions(Perm.marks.reopen)
  reopen(@CurrentActor() actor: Actor, @Param('id') id: string, @Body() dto: ReopenDto) {
    return this.assessments.reopen(actor, id, dto.reason);
  }
}
