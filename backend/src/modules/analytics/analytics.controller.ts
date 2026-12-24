import { Body, Controller, Get, Post, Query, StreamableFile, UseGuards } from '@nestjs/common';
import { Actor, CurrentActor, RequirePermissions } from '../../common/decorators';
import { Perm } from '../../common/permissions';
import { PrintFreezeGuard } from '../billing/billing.guard';
import { AnalyticsService } from './analytics.service';
import { ShareSummaryDto, TermQueryDto } from './analytics.dto';

@Controller('analytics')
export class AnalyticsController {
  constructor(private readonly analytics: AnalyticsService) {}

  @Get('overview')
  @RequirePermissions(Perm.analytics.view)
  overview(@CurrentActor() actor: Actor, @Query() q: TermQueryDto) {
    return this.analytics.overview(actor, q.termId);
  }

  @Get('overview.pdf')
  @RequirePermissions(Perm.analytics.print)
  @UseGuards(PrintFreezeGuard)
  async pdf(@CurrentActor() actor: Actor, @Query() q: TermQueryDto): Promise<StreamableFile> {
    const buf = await this.analytics.pdf(actor, q.termId);
    return new StreamableFile(buf, { type: 'application/pdf', disposition: 'inline; filename="analytics.pdf"' });
  }

  @Get('export.csv')
  @RequirePermissions(Perm.analytics.save)
  @UseGuards(PrintFreezeGuard)
  async csv(@CurrentActor() actor: Actor, @Query() q: TermQueryDto): Promise<StreamableFile> {
    const text = await this.analytics.csv(actor, q.termId);
    return new StreamableFile(Buffer.from(text, 'utf8'), { type: 'text/csv', disposition: 'attachment; filename="analytics.csv"' });
  }

  @Post('shares')
  @RequirePermissions(Perm.analytics.share)
  share(@CurrentActor() actor: Actor, @Body() dto: ShareSummaryDto) {
    return this.analytics.shareSummary(actor, dto);
  }
}
