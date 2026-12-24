import { BadRequestException, Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post, Query, StreamableFile, UseGuards } from '@nestjs/common';
import { isUUID } from 'class-validator';
import { Actor, CurrentActor, RequirePermissions } from '../../common/decorators';
import { PrintFreezeGuard } from '../billing/billing.guard';
import { Perm } from '../../common/permissions';
import { CounsellingService } from './counselling.service';
import { CreateNoteDto, UpdateNoteDto } from './dto';

// Only the counsellor and the head teacher hold these permissions (RESTRICTED). The routes check them too.
@Controller('counselling')
export class CounsellingController {
  constructor(private readonly counselling: CounsellingService) {}

  @Get('notes')
  @RequirePermissions(Perm.counselling.view)
  list(@CurrentActor() actor: Actor, @Query('learnerId') learnerId?: string) {
    if (learnerId && !isUUID(learnerId)) throw new BadRequestException('learnerId must be a learner id');
    return this.counselling.list(actor, learnerId || undefined);
  }

  @Get('notes/:id')
  @RequirePermissions(Perm.counselling.view)
  getOne(@CurrentActor() actor: Actor, @Param('id', ParseUUIDPipe) id: string) {
    return this.counselling.getOne(actor, id);
  }

  @Post('notes')
  @RequirePermissions(Perm.counselling.edit)
  create(@CurrentActor() actor: Actor, @Body() dto: CreateNoteDto) {
    return this.counselling.create(actor, dto);
  }

  @Patch('notes/:id')
  @RequirePermissions(Perm.counselling.edit)
  update(@CurrentActor() actor: Actor, @Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateNoteDto) {
    return this.counselling.update(actor, id, dto);
  }

  @Get('notes/:id/pdf')
  @RequirePermissions(Perm.counselling.print)
  @UseGuards(PrintFreezeGuard)
  async pdf(@CurrentActor() actor: Actor, @Param('id', ParseUUIDPipe) id: string): Promise<StreamableFile> {
    const buf = await this.counselling.pdf(actor, id);
    return new StreamableFile(buf, { type: 'application/pdf', disposition: `inline; filename="counselling-note-${id}.pdf"` });
  }
}
