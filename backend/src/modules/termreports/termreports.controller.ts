import { Body, Controller, Get, Param, Post, Put, Query, StreamableFile, UseGuards } from '@nestjs/common';
import { PrintFreezeGuard } from '../billing/billing.guard';
import { Public } from '../../common/decorators';
import { Actor, CurrentActor, RequirePermissions } from '../../common/decorators';
import { Perm } from '../../common/permissions';
import { ClassTermQueryDto, CommentDto, DecisionDto, PrintDto, ReportQueryDto, RequestDelegationDto, SaveMarksDto, SetAssignmentDto, StageDto, SubjectQueryDto, TermQueryDto, AssignmentQueryDto } from './dto';
import { TermReportsService } from './termreports.service';

// Term reports (MOT and EOT). The route checks name the permission a user needs for each step.
// Writing marks is checked in the service, because the DOS enters marks by approved delegation, not by marks.edit.
@Controller('term-reports')
export class TermReportsController {
  constructor(private readonly reports: TermReportsService) {}

  @Get('assignments')
  @RequirePermissions(Perm.marks.view)
  listAssignments(@CurrentActor() actor: Actor, @Query() q: AssignmentQueryDto) {
    return this.reports.listAssignments(actor, q.classId);
  }

  @Get('teachers')
  @RequirePermissions(Perm.marks.setup)
  teachers(@CurrentActor() actor: Actor) {
    return this.reports.listTeachers(actor.schoolId);
  }

  @Put('assignments')
  @RequirePermissions(Perm.marks.setup)
  setAssignment(@CurrentActor() actor: Actor, @Body() dto: SetAssignmentDto) {
    return this.reports.setAssignment(actor, dto);
  }

  @Get('grid')
  @RequirePermissions(Perm.marks.view)
  grid(@CurrentActor() actor: Actor, @Query() q: SubjectQueryDto) {
    return this.reports.grid(actor, q);
  }

  @Put('marks')
  @RequirePermissions(Perm.marks.view)
  saveMarks(@CurrentActor() actor: Actor, @Body() dto: SaveMarksDto) {
    return this.reports.saveMarks(actor, dto);
  }

  @Get('delegations')
  @RequirePermissions(Perm.marks.view)
  listDelegations(@CurrentActor() actor: Actor) {
    return this.reports.listDelegations(actor);
  }

  @Post('delegations')
  @RequirePermissions(Perm.marks.delegate)
  requestEntry(@CurrentActor() actor: Actor, @Body() dto: RequestDelegationDto) {
    return this.reports.requestEntry(actor, dto);
  }

  @Post('delegations/unlock')
  @RequirePermissions(Perm.marks.delegate)
  requestUnlock(@CurrentActor() actor: Actor, @Body() dto: RequestDelegationDto) {
    return this.reports.requestUnlock(actor, dto);
  }

  @Post('delegations/:id/approve')
  @RequirePermissions(Perm.marks.approve)
  approve(@CurrentActor() actor: Actor, @Param('id') id: string, @Body() dto: DecisionDto) {
    return this.reports.decide(actor, id, 'approve', dto);
  }

  @Post('delegations/:id/reject')
  @RequirePermissions(Perm.marks.approve)
  reject(@CurrentActor() actor: Actor, @Param('id') id: string, @Body() dto: DecisionDto) {
    return this.reports.decide(actor, id, 'reject', dto);
  }

  @Post('delegations/:id/revoke')
  @RequirePermissions(Perm.marks.approve)
  revoke(@CurrentActor() actor: Actor, @Param('id') id: string, @Body() dto: DecisionDto) {
    return this.reports.decide(actor, id, 'revoke', dto);
  }

  @Get('stages')
  @RequirePermissions(Perm.marks.report)
  getStage(@CurrentActor() actor: Actor, @Query() q: StageDto) {
    return this.reports.getStage(actor, q);
  }

  @Post('stages/eot/open')
  @RequirePermissions(Perm.marks.report)
  openEot(@CurrentActor() actor: Actor, @Body() dto: StageDto) {
    return this.reports.openEot(actor, dto);
  }

  @Post('stages/eot/close')
  @RequirePermissions(Perm.marks.report)
  closeEot(@CurrentActor() actor: Actor, @Body() dto: StageDto) {
    return this.reports.closeEot(actor, dto);
  }

  @Get('dashboard')
  @RequirePermissions(Perm.marks.view)
  dashboard(@CurrentActor() actor: Actor, @Query() q: TermQueryDto) {
    return this.reports.dashboard(actor, q);
  }

  @Get('comments')
  @RequirePermissions(Perm.marks.view)
  listComments(@CurrentActor() actor: Actor, @Query() q: ClassTermQueryDto) {
    return this.reports.listComments(actor, q);
  }

  // The class teacher writes the class teacher comment, the head teacher the head teacher comment. The service checks which.
  @Put('comments')
  @RequirePermissions(Perm.marks.view)
  saveComment(@CurrentActor() actor: Actor, @Body() dto: CommentDto) {
    return this.reports.saveComment(actor, dto);
  }

  // Preview data for one learner (JSON, no PDF).
  @Get('learners/:learnerId/report')
  @RequirePermissions(Perm.marks.report)
  learnerReport(@CurrentActor() actor: Actor, @Param('learnerId') learnerId: string, @Query() q: ReportQueryDto) {
    return this.reports.learnerReport(actor, learnerId, q);
  }

  // One learner gives a PDF. A stream, a class or all classes gives a ZIP.
  @Post('print')
  @UseGuards(PrintFreezeGuard)
  @RequirePermissions(Perm.marks.report)
  async print(@CurrentActor() actor: Actor, @Body() dto: PrintDto): Promise<StreamableFile> {
    const out = await this.reports.print(actor, dto);
    return new StreamableFile(out.body, { type: out.contentType, disposition: `attachment; filename="${out.filename}"` });
  }

  // Public. Returns the school, learner, class, term and report type only. No marks.
  @Public()
  @Get('verify/:token')
  verify(@Param('token') token: string) {
    return this.reports.verify(token);
  }
}
