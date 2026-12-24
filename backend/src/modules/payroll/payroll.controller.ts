import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Put, StreamableFile, UseGuards } from '@nestjs/common';
import { Actor, CurrentActor, RequirePermissions } from '../../common/decorators';
import { Perm } from '../../common/permissions';
import { PrintFreezeGuard } from '../billing/billing.guard';
import { PayDto, PayrollShareDto, RunDto, SalaryDto } from './payroll.dto';
import { PayrollService } from './payroll.service';

@Controller('payroll')
export class PayrollController {
  constructor(private readonly payroll: PayrollService) {}

  @Get('salaries')
  @RequirePermissions(Perm.payroll.view)
  listSalaries(@CurrentActor() actor: Actor) {
    return this.payroll.listSalaries(actor);
  }

  @Get('salaries/:staffId')
  @RequirePermissions(Perm.payroll.view)
  getSalary(@CurrentActor() actor: Actor, @Param('staffId', ParseUUIDPipe) staffId: string) {
    return this.payroll.getSalary(actor, staffId);
  }

  @Put('salaries/:staffId')
  @RequirePermissions(Perm.payroll.edit)
  upsertSalary(@CurrentActor() actor: Actor, @Param('staffId', ParseUUIDPipe) staffId: string, @Body() dto: SalaryDto) {
    return this.payroll.upsertSalary(actor, staffId, dto);
  }

  @Get('runs')
  @RequirePermissions(Perm.payroll.view)
  listRuns(@CurrentActor() actor: Actor) {
    return this.payroll.listRuns(actor);
  }

  @Post('runs')
  @RequirePermissions(Perm.payroll.edit)
  createRun(@CurrentActor() actor: Actor, @Body() dto: RunDto) {
    return this.payroll.createRun(actor, dto);
  }

  @Get('runs/:id')
  @RequirePermissions(Perm.payroll.view)
  getRun(@CurrentActor() actor: Actor, @Param('id', ParseUUIDPipe) id: string) {
    return this.payroll.getRun(actor, id);
  }

  @Post('runs/:id/recalculate')
  @RequirePermissions(Perm.payroll.edit)
  recalculateRun(@CurrentActor() actor: Actor, @Param('id', ParseUUIDPipe) id: string) {
    return this.payroll.recalculateRun(actor, id);
  }

  // Head teacher only (RESTRICTED in permissions.ts).
  @Post('runs/:id/approve')
  @RequirePermissions(Perm.payroll.approve)
  approveRun(@CurrentActor() actor: Actor, @Param('id', ParseUUIDPipe) id: string) {
    return this.payroll.approveRun(actor, id);
  }

  @Post('runs/:id/pay')
  @RequirePermissions(Perm.payroll.pay)
  payRun(@CurrentActor() actor: Actor, @Param('id', ParseUUIDPipe) id: string, @Body() dto: PayDto) {
    return this.payroll.payRun(actor, id, dto);
  }

  @Get('runs/:id/print')
  @RequirePermissions(Perm.payroll.print)
  @UseGuards(PrintFreezeGuard)
  async printRun(@CurrentActor() actor: Actor, @Param('id', ParseUUIDPipe) id: string): Promise<StreamableFile> {
    const buf = await this.payroll.runPdf(actor, id);
    return new StreamableFile(buf, { type: 'application/pdf', disposition: 'inline; filename="payroll-register.pdf"' });
  }

  @Get('runs/:id/payslips/:lineId/print')
  @RequirePermissions(Perm.payroll.print)
  @UseGuards(PrintFreezeGuard)
  async printPayslip(
    @CurrentActor() actor: Actor,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('lineId', ParseUUIDPipe) lineId: string,
  ): Promise<StreamableFile> {
    const buf = await this.payroll.payslipPdf(actor, id, lineId);
    return new StreamableFile(buf, { type: 'application/pdf', disposition: 'inline; filename="payslip.pdf"' });
  }

  @Get('runs/:id/export.csv')
  @RequirePermissions(Perm.payroll.save)
  @UseGuards(PrintFreezeGuard)
  async exportRun(@CurrentActor() actor: Actor, @Param('id', ParseUUIDPipe) id: string): Promise<StreamableFile> {
    const csv = await this.payroll.runCsv(actor, id);
    return new StreamableFile(Buffer.from(csv, 'utf8'), { type: 'text/csv', disposition: 'attachment; filename="payroll-run.csv"' });
  }

  @Post('shares')
  @RequirePermissions(Perm.payroll.share)
  shareNote(@CurrentActor() actor: Actor, @Body() dto: PayrollShareDto) {
    return this.payroll.shareNote(actor, dto);
  }
}
