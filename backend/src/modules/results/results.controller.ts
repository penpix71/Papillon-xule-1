import { Body, Controller, Get, Param, Patch, Post, Query, StreamableFile, UseGuards } from '@nestjs/common';
import { Actor, CurrentActor, RequirePermissions } from '../../common/decorators';
import { PrintFreezeGuard } from '../billing/billing.guard';
import { Perm } from '../../common/permissions';
import { ResultsService } from './results.service';
import { ApproveDto, GenerateResultsDto, RemarkDto } from './dto';

@Controller('results')
export class ResultsController {
  constructor(private readonly results: ResultsService) {}

  @Post('generate')
  @RequirePermissions(Perm.reports.generate)
  generate(@CurrentActor() actor: Actor, @Body() dto: GenerateResultsDto) {
    return this.results.generate(actor, dto.classId, dto.termId);
  }

  @Get('cards')
  @RequirePermissions(Perm.reports.view)
  list(@CurrentActor() actor: Actor, @Query('classId') classId?: string, @Query('termId') termId?: string) {
    return this.results.list(actor, { classId, termId });
  }

  @Get('cards/:id')
  @RequirePermissions(Perm.reports.view)
  getOne(@CurrentActor() actor: Actor, @Param('id') id: string) {
    return this.results.getOne(actor, id);
  }

  @Patch('cards/:id/remarks')
  @RequirePermissions(Perm.reports.edit)
  remark(@CurrentActor() actor: Actor, @Param('id') id: string, @Body() dto: RemarkDto) {
    return this.results.remark(actor, id, dto);
  }

  @Post('cards/:id/approve')
  @RequirePermissions(Perm.reports.approve)
  approve(@CurrentActor() actor: Actor, @Param('id') id: string, @Body() dto: ApproveDto) {
    return this.results.approve(actor, id, dto);
  }

  @Get('cards/:id/pdf')
  @RequirePermissions(Perm.reports.print)
  @UseGuards(PrintFreezeGuard)
  async pdf(@CurrentActor() actor: Actor, @Param('id') id: string): Promise<StreamableFile> {
    const buf = await this.results.pdf(actor, id);
    return new StreamableFile(buf, { type: 'application/pdf', disposition: `inline; filename="report-${id}.pdf"` });
  }
}
