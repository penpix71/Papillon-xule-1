import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post, Query, StreamableFile, UseGuards } from '@nestjs/common';
import { Actor, CurrentActor, RequirePermissions } from '../../common/decorators';
import { Perm } from '../../common/permissions';
import { PrintFreezeGuard } from '../billing/billing.guard';
import { CreateStaffDto, HrShareDto, LeaveDto, UpdateStaffDto } from './dto';
import { HrService } from './hr.service';

@Controller('hr')
export class HrController {
  constructor(private readonly hr: HrService) {}

  @Get('staff')
  @RequirePermissions(Perm.hr.view)
  listStaff(@CurrentActor() actor: Actor, @Query('status') status?: string) {
    return this.hr.listStaff(actor, status);
  }

  // Declared before ':id' so the path is not read as a staff id.
  @Get('staff/print')
  @RequirePermissions(Perm.hr.print)
  @UseGuards(PrintFreezeGuard)
  async printStaff(@CurrentActor() actor: Actor): Promise<StreamableFile> {
    const buf = await this.hr.staffListPdf(actor);
    return new StreamableFile(buf, { type: 'application/pdf', disposition: 'inline; filename="staff-list.pdf"' });
  }

  @Get('staff/export.csv')
  @RequirePermissions(Perm.hr.save)
  @UseGuards(PrintFreezeGuard)
  async exportStaff(@CurrentActor() actor: Actor): Promise<StreamableFile> {
    const csv = await this.hr.staffCsv(actor);
    return new StreamableFile(Buffer.from(csv, 'utf8'), { type: 'text/csv', disposition: 'attachment; filename="staff.csv"' });
  }

  @Post('staff')
  @RequirePermissions(Perm.hr.edit)
  createStaff(@CurrentActor() actor: Actor, @Body() dto: CreateStaffDto) {
    return this.hr.createStaff(actor, dto);
  }

  @Get('staff/:id')
  @RequirePermissions(Perm.hr.view)
  getStaff(@CurrentActor() actor: Actor, @Param('id', ParseUUIDPipe) id: string) {
    return this.hr.getStaff(actor, id);
  }

  @Patch('staff/:id')
  @RequirePermissions(Perm.hr.edit)
  updateStaff(@CurrentActor() actor: Actor, @Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateStaffDto) {
    return this.hr.updateStaff(actor, id, dto);
  }

  @Get('leave')
  @RequirePermissions(Perm.hr.view)
  listLeave(@CurrentActor() actor: Actor, @Query('staffId') staffId?: string, @Query('status') status?: string) {
    return this.hr.listLeave(actor, { staffId, status });
  }

  @Post('leave')
  @RequirePermissions(Perm.hr.edit)
  requestLeave(@CurrentActor() actor: Actor, @Body() dto: LeaveDto) {
    return this.hr.requestLeave(actor, dto);
  }

  // Head teacher and DOS only (RESTRICTED in permissions.ts).
  @Post('leave/:id/approve')
  @RequirePermissions(Perm.hr.approve)
  approveLeave(@CurrentActor() actor: Actor, @Param('id', ParseUUIDPipe) id: string) {
    return this.hr.decideLeave(actor, id, 'approved');
  }

  @Post('leave/:id/decline')
  @RequirePermissions(Perm.hr.approve)
  declineLeave(@CurrentActor() actor: Actor, @Param('id', ParseUUIDPipe) id: string) {
    return this.hr.decideLeave(actor, id, 'declined');
  }

  @Post('shares')
  @RequirePermissions(Perm.hr.share)
  shareNote(@CurrentActor() actor: Actor, @Body() dto: HrShareDto) {
    return this.hr.shareNote(actor, dto);
  }
}
