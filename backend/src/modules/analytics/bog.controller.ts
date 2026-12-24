import { Body, Controller, Get, Post, Query, StreamableFile, UseGuards } from '@nestjs/common';
import { Actor, CurrentActor, RequirePermissions } from '../../common/decorators';
import { Perm } from '../../common/permissions';
import { PrintFreezeGuard } from '../billing/billing.guard';
import { ShareSummaryDto, TermQueryDto } from './analytics.dto';
import { BogService } from './bog.service';

@Controller('bog')
export class BogController {
  constructor(private readonly bog: BogService) {}

  @Get('pack')
  @RequirePermissions(Perm.bog.view)
  pack(@CurrentActor() actor: Actor, @Query() q: TermQueryDto) {
    return this.bog.pack(actor, q.termId);
  }

  @Get('pack.pdf')
  @RequirePermissions(Perm.bog.print)
  @UseGuards(PrintFreezeGuard)
  async pdf(@CurrentActor() actor: Actor, @Query() q: TermQueryDto): Promise<StreamableFile> {
    const buf = await this.bog.pdf(actor, q.termId);
    return new StreamableFile(buf, { type: 'application/pdf', disposition: 'inline; filename="bog-pack.pdf"' });
  }

  @Get('pack.csv')
  @RequirePermissions(Perm.bog.save)
  @UseGuards(PrintFreezeGuard)
  async csv(@CurrentActor() actor: Actor, @Query() q: TermQueryDto): Promise<StreamableFile> {
    const text = await this.bog.csv(actor, q.termId);
    return new StreamableFile(Buffer.from(text, 'utf8'), { type: 'text/csv', disposition: 'attachment; filename="bog-pack.csv"' });
  }

  @Post('shares')
  @RequirePermissions(Perm.bog.share)
  share(@CurrentActor() actor: Actor, @Body() dto: ShareSummaryDto) {
    return this.bog.shareSummary(actor, dto);
  }
}
