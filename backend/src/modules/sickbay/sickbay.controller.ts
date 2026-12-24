import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post, Query, StreamableFile, UseGuards } from '@nestjs/common';
import { Actor, CurrentActor, RequirePermissions } from '../../common/decorators';
import { Perm } from '../../common/permissions';
import { PrintFreezeGuard } from '../billing/billing.guard';
import { DischargeDto, UpdateVisitDto, VisitDto, VisitShareDto } from './dto';
import { SickbayService } from './sickbay.service';

@Controller('sickbay')
export class SickbayController {
  constructor(private readonly sickbay: SickbayService) {}

  @Get('visits')
  @RequirePermissions(Perm.sickbay.view)
  list(
    @CurrentActor() actor: Actor,
    @Query('status') status?: string,
    @Query('learnerId', new ParseUUIDPipe({ optional: true })) learnerId?: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
  ) {
    return this.sickbay.list(actor, { status, learnerId, from, to });
  }

  @Post('visits')
  @RequirePermissions(Perm.sickbay.edit)
  create(@CurrentActor() actor: Actor, @Body() dto: VisitDto) {
    return this.sickbay.create(actor, dto);
  }

  // Declared before ':id' so the path is not read as a visit id.
  @Get('export.csv')
  @RequirePermissions(Perm.sickbay.save)
  @UseGuards(PrintFreezeGuard)
  async exportCsv(@CurrentActor() actor: Actor, @Query('from') from: string, @Query('to') to: string): Promise<StreamableFile> {
    const csv = await this.sickbay.exportCsv(actor, from, to);
    return new StreamableFile(Buffer.from(csv, 'utf8'), { type: 'text/csv', disposition: 'attachment; filename="sickbay-visits.csv"' });
  }

  @Get('register.pdf')
  @RequirePermissions(Perm.sickbay.print)
  @UseGuards(PrintFreezeGuard)
  async register(@CurrentActor() actor: Actor, @Query('from') from: string, @Query('to') to: string): Promise<StreamableFile> {
    const buf = await this.sickbay.registerPdf(actor, from, to);
    return new StreamableFile(buf, { type: 'application/pdf', disposition: 'inline; filename="sickbay-register.pdf"' });
  }

  @Get('visits/:id')
  @RequirePermissions(Perm.sickbay.view)
  getOne(@CurrentActor() actor: Actor, @Param('id', ParseUUIDPipe) id: string) {
    return this.sickbay.getOne(actor, id);
  }

  @Patch('visits/:id')
  @RequirePermissions(Perm.sickbay.edit)
  update(@CurrentActor() actor: Actor, @Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateVisitDto) {
    return this.sickbay.update(actor, id, dto);
  }

  @Post('visits/:id/discharge')
  @RequirePermissions(Perm.sickbay.edit)
  discharge(@CurrentActor() actor: Actor, @Param('id', ParseUUIDPipe) id: string, @Body() dto: DischargeDto) {
    return this.sickbay.discharge(actor, id, dto);
  }

  @Post('visits/:id/notify')
  @RequirePermissions(Perm.sickbay.message)
  notify(@CurrentActor() actor: Actor, @Param('id', ParseUUIDPipe) id: string) {
    return this.sickbay.notifyGuardians(actor, id);
  }

  @Post('visits/:id/share')
  @RequirePermissions(Perm.sickbay.share)
  share(@CurrentActor() actor: Actor, @Param('id', ParseUUIDPipe) id: string, @Body() dto: VisitShareDto) {
    return this.sickbay.shareVisit(actor, id, dto);
  }
}
