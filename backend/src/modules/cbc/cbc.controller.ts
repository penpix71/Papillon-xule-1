import { Body, Controller, Delete, Get, Param, Patch, Post, Put, Query, StreamableFile, UseGuards } from '@nestjs/common';
import { Actor, CurrentActor, RequirePermissions } from '../../common/decorators';
import { Perm } from '../../common/permissions';
import { PrintFreezeGuard } from '../billing/billing.guard';
import { CbcService } from './cbc.service';
import {
  CbcExportQueryDto,
  CommentDto,
  CreateStrandDto,
  CreateSubStrandDto,
  RatingsDto,
  ScaleDto,
  ShareReportDto,
  SheetQueryDto,
  TermOnlyQueryDto,
  UpdateStrandDto,
  UpdateSubStrandDto,
} from './dto';

@Controller('cbc')
export class CbcController {
  constructor(private readonly cbc: CbcService) {}

  // ---- scale ----

  @Get('scale')
  @RequirePermissions(Perm.cbc.view)
  scale(@CurrentActor() actor: Actor) {
    return this.cbc.getScale(actor);
  }

  @Put('scale')
  @RequirePermissions(Perm.cbc.edit)
  setScale(@CurrentActor() actor: Actor, @Body() dto: ScaleDto) {
    return this.cbc.setScale(actor, dto);
  }

  // ---- strands and sub-strands ----

  @Get('strands')
  @RequirePermissions(Perm.cbc.view)
  strands(@CurrentActor() actor: Actor, @Query() q: SheetQueryDto) {
    return this.cbc.listStrands(actor, q);
  }

  @Post('strands')
  @RequirePermissions(Perm.cbc.edit)
  createStrand(@CurrentActor() actor: Actor, @Body() dto: CreateStrandDto) {
    return this.cbc.createStrand(actor, dto);
  }

  @Patch('strands/:id')
  @RequirePermissions(Perm.cbc.edit)
  updateStrand(@CurrentActor() actor: Actor, @Param('id') id: string, @Body() dto: UpdateStrandDto) {
    return this.cbc.updateStrand(actor, id, dto);
  }

  @Delete('strands/:id')
  @RequirePermissions(Perm.cbc.edit)
  deleteStrand(@CurrentActor() actor: Actor, @Param('id') id: string) {
    return this.cbc.deleteStrand(actor, id);
  }

  @Post('strands/:id/sub-strands')
  @RequirePermissions(Perm.cbc.edit)
  addSubStrand(@CurrentActor() actor: Actor, @Param('id') id: string, @Body() dto: CreateSubStrandDto) {
    return this.cbc.addSubStrand(actor, id, dto);
  }

  @Patch('sub-strands/:id')
  @RequirePermissions(Perm.cbc.edit)
  updateSubStrand(@CurrentActor() actor: Actor, @Param('id') id: string, @Body() dto: UpdateSubStrandDto) {
    return this.cbc.updateSubStrand(actor, id, dto);
  }

  @Delete('sub-strands/:id')
  @RequirePermissions(Perm.cbc.edit)
  deleteSubStrand(@CurrentActor() actor: Actor, @Param('id') id: string) {
    return this.cbc.deleteSubStrand(actor, id);
  }

  // ---- rating sheet, ratings and comments ----

  @Get('sheet')
  @RequirePermissions(Perm.cbc.view)
  sheet(@CurrentActor() actor: Actor, @Query() q: SheetQueryDto) {
    return this.cbc.sheet(actor, q);
  }

  @Put('ratings')
  @RequirePermissions(Perm.cbc.edit)
  saveRatings(@CurrentActor() actor: Actor, @Body() dto: RatingsDto) {
    return this.cbc.saveRatings(actor, dto);
  }

  @Put('comments')
  @RequirePermissions(Perm.cbc.edit)
  saveComment(@CurrentActor() actor: Actor, @Body() dto: CommentDto) {
    return this.cbc.saveComment(actor, dto);
  }

  // ---- learner report ----

  // Declared before 'report/:learnerId' routes that share the prefix, so the path is read correctly.
  @Get('export.csv')
  @RequirePermissions(Perm.cbc.save)
  @UseGuards(PrintFreezeGuard)
  async exportCsv(@CurrentActor() actor: Actor, @Query() q: CbcExportQueryDto): Promise<StreamableFile> {
    const csv = await this.cbc.exportCsv(actor, q);
    return new StreamableFile(Buffer.from(csv, 'utf8'), { type: 'text/csv', disposition: 'attachment; filename="cbc-ratings.csv"' });
  }

  @Get('report/:learnerId')
  @RequirePermissions(Perm.cbc.view)
  report(@CurrentActor() actor: Actor, @Param('learnerId') learnerId: string, @Query() q: TermOnlyQueryDto) {
    return this.cbc.report(actor, learnerId, q.termId);
  }

  @Get('report/:learnerId/pdf')
  @RequirePermissions(Perm.cbc.print)
  @UseGuards(PrintFreezeGuard)
  async reportPdf(@CurrentActor() actor: Actor, @Param('learnerId') learnerId: string, @Query() q: TermOnlyQueryDto): Promise<StreamableFile> {
    const buf = await this.cbc.reportPdf(actor, learnerId, q.termId);
    return new StreamableFile(buf, { type: 'application/pdf', disposition: `inline; filename="cbc-report-${learnerId}.pdf"` });
  }

  @Post('report/:learnerId/share')
  @RequirePermissions(Perm.cbc.share)
  shareReport(@CurrentActor() actor: Actor, @Param('learnerId') learnerId: string, @Body() dto: ShareReportDto) {
    return this.cbc.shareReport(actor, learnerId, dto);
  }
}
