import { Body, Controller, Delete, Get, Param, Patch, Post, Query, StreamableFile, UseGuards } from '@nestjs/common';
import { Actor, CurrentActor, RequirePermissions } from '../../common/decorators';
import { Perm } from '../../common/permissions';
import { PrintFreezeGuard } from '../billing/billing.guard';
import { TimetableService } from './timetable.service';
import { CreatePeriodDto, CreateSlotDto, GridQueryDto, ShareTimetableDto, SlotQueryDto, TermQueryDto, UpdatePeriodDto, UpdateSlotDto } from './dto';

@Controller('timetable')
export class TimetableController {
  constructor(private readonly timetable: TimetableService) {}

  @Get('periods')
  @RequirePermissions(Perm.timetable.view)
  periods(@CurrentActor() actor: Actor, @Query() q: TermQueryDto) {
    return this.timetable.listPeriods(actor, q.termId);
  }

  @Post('periods')
  @RequirePermissions(Perm.timetable.edit)
  createPeriod(@CurrentActor() actor: Actor, @Body() dto: CreatePeriodDto) {
    return this.timetable.createPeriod(actor, dto);
  }

  @Patch('periods/:id')
  @RequirePermissions(Perm.timetable.edit)
  updatePeriod(@CurrentActor() actor: Actor, @Param('id') id: string, @Body() dto: UpdatePeriodDto) {
    return this.timetable.updatePeriod(actor, id, dto);
  }

  @Delete('periods/:id')
  @RequirePermissions(Perm.timetable.edit)
  deletePeriod(@CurrentActor() actor: Actor, @Param('id') id: string) {
    return this.timetable.deletePeriod(actor, id);
  }

  @Get('slots')
  @RequirePermissions(Perm.timetable.view)
  slots(@CurrentActor() actor: Actor, @Query() q: SlotQueryDto) {
    return this.timetable.listSlots(actor, q);
  }

  @Post('slots')
  @RequirePermissions(Perm.timetable.edit)
  createSlot(@CurrentActor() actor: Actor, @Body() dto: CreateSlotDto) {
    return this.timetable.createSlot(actor, dto);
  }

  @Patch('slots/:id')
  @RequirePermissions(Perm.timetable.edit)
  updateSlot(@CurrentActor() actor: Actor, @Param('id') id: string, @Body() dto: UpdateSlotDto) {
    return this.timetable.updateSlot(actor, id, dto);
  }

  @Delete('slots/:id')
  @RequirePermissions(Perm.timetable.edit)
  deleteSlot(@CurrentActor() actor: Actor, @Param('id') id: string) {
    return this.timetable.deleteSlot(actor, id);
  }

  // The people who can be put on a timetable. Needs only timetable.view, so a DOS can pick a teacher.
  @Get('teachers')
  @RequirePermissions(Perm.timetable.view)
  teachers(@CurrentActor() actor: Actor) {
    return this.timetable.teachers(actor);
  }

  // The grid view: one class or one teacher, day by day.
  @Get('grid')
  @RequirePermissions(Perm.timetable.view)
  grid(@CurrentActor() actor: Actor, @Query() q: GridQueryDto) {
    return this.timetable.grid(actor, q);
  }

  // Declared before any ':id' route so the path is not read as an id.
  @Get('print')
  @RequirePermissions(Perm.timetable.print)
  @UseGuards(PrintFreezeGuard)
  async print(@CurrentActor() actor: Actor, @Query() q: GridQueryDto): Promise<StreamableFile> {
    const buf = await this.timetable.printPdf(actor, q);
    const who = q.classId ? `class-${q.classId}` : `teacher-${q.teacherId}`;
    return new StreamableFile(buf, { type: 'application/pdf', disposition: `inline; filename="timetable-${who}.pdf"` });
  }

  @Get('export.csv')
  @RequirePermissions(Perm.timetable.save)
  @UseGuards(PrintFreezeGuard)
  async exportCsv(@CurrentActor() actor: Actor, @Query() q: TermQueryDto): Promise<StreamableFile> {
    const csv = await this.timetable.exportCsv(actor, q.termId);
    return new StreamableFile(Buffer.from(csv, 'utf8'), { type: 'text/csv', disposition: 'attachment; filename="timetable.csv"' });
  }

  @Post('share')
  @RequirePermissions(Perm.timetable.share)
  share(@CurrentActor() actor: Actor, @Body() dto: ShareTimetableDto) {
    return this.timetable.share(actor, dto);
  }
}
