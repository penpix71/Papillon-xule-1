import { BadRequestException, Body, Controller, Delete, Get, Param, ParseUUIDPipe, Patch, Post, Query, StreamableFile, UseGuards } from '@nestjs/common';
import { isUUID } from 'class-validator';
import { Actor, CurrentActor, RequirePermissions } from '../../common/decorators';
import { PrintFreezeGuard } from '../billing/billing.guard';
import { Perm } from '../../common/permissions';
import { CreateIncidentDto, DecideDto, UpdateIncidentDto, VoidDto } from './dto';
import { DisciplineService } from './discipline.service';

@Controller('discipline')
export class DisciplineController {
  constructor(private readonly discipline: DisciplineService) {}

  @Get('options')
  @RequirePermissions(Perm.discipline.view)
  options(@CurrentActor() actor: Actor) {
    return this.discipline.options(actor);
  }

  @Get('incidents')
  @RequirePermissions(Perm.discipline.view)
  list(@CurrentActor() actor: Actor, @Query('learnerId') learnerId?: string) {
    if (learnerId && !isUUID(learnerId)) throw new BadRequestException('learnerId must be a learner id');
    return this.discipline.list(actor, learnerId || undefined);
  }

  @Post('incidents')
  @RequirePermissions(Perm.discipline.edit)
  create(@CurrentActor() actor: Actor, @Body() dto: CreateIncidentDto) {
    return this.discipline.create(actor, dto);
  }

  @Patch('incidents/:id')
  @RequirePermissions(Perm.discipline.edit)
  update(@CurrentActor() actor: Actor, @Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateIncidentDto) {
    return this.discipline.update(actor, id, dto);
  }

  @Post('incidents/:id/actions')
  @RequirePermissions(Perm.discipline.decide)
  decide(@CurrentActor() actor: Actor, @Param('id', ParseUUIDPipe) id: string, @Body() dto: DecideDto) {
    return this.discipline.decide(actor, id, dto);
  }

  @Post('incidents/:id/notify-parent')
  @RequirePermissions(Perm.discipline.message)
  notifyParent(@CurrentActor() actor: Actor, @Param('id', ParseUUIDPipe) id: string) {
    return this.discipline.notifyParent(actor, id);
  }

  // Soft delete: the incident is kept and marked voided with the reason given in the body.
  @Delete('incidents/:id')
  @RequirePermissions(Perm.discipline.delete)
  voidIncident(@CurrentActor() actor: Actor, @Param('id', ParseUUIDPipe) id: string, @Body() dto: VoidDto) {
    return this.discipline.voidIncident(actor, id, dto);
  }

  @Get('learners/:learnerId/record.pdf')
  @RequirePermissions(Perm.discipline.print)
  @UseGuards(PrintFreezeGuard)
  async recordPdf(@CurrentActor() actor: Actor, @Param('learnerId', ParseUUIDPipe) learnerId: string): Promise<StreamableFile> {
    const buf = await this.discipline.recordPdf(actor, learnerId);
    return new StreamableFile(buf, { type: 'application/pdf', disposition: `inline; filename="discipline-${learnerId}.pdf"` });
  }
}
