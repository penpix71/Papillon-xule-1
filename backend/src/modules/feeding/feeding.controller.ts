import { Body, Controller, Get, Post, Put, Query, StreamableFile, UseGuards } from '@nestjs/common';
import { Actor, CurrentActor, RequirePermissions } from '../../common/decorators';
import { Perm } from '../../common/permissions';
import { PrintFreezeGuard } from '../billing/billing.guard';
import { FeedingShareDto, MenuDto, ServingDto } from './dto';
import { FeedingService } from './feeding.service';

@Controller('feeding')
export class FeedingController {
  constructor(private readonly feeding: FeedingService) {}

  @Get('menus')
  @RequirePermissions(Perm.feeding.view)
  menus(@CurrentActor() actor: Actor, @Query('from') from: string, @Query('to') to: string) {
    return this.feeding.listMenus(actor, from, to);
  }

  @Put('menus')
  @RequirePermissions(Perm.feeding.edit)
  upsertMenu(@CurrentActor() actor: Actor, @Body() dto: MenuDto) {
    return this.feeding.upsertMenu(actor, dto);
  }

  @Get('servings')
  @RequirePermissions(Perm.feeding.view)
  servings(@CurrentActor() actor: Actor, @Query('from') from: string, @Query('to') to: string) {
    return this.feeding.listServings(actor, from, to);
  }

  @Put('servings')
  @RequirePermissions(Perm.feeding.edit)
  upsertServing(@CurrentActor() actor: Actor, @Body() dto: ServingDto) {
    return this.feeding.upsertServing(actor, dto);
  }

  @Get('summary')
  @RequirePermissions(Perm.feeding.view)
  summary(@CurrentActor() actor: Actor, @Query('from') from: string, @Query('to') to: string) {
    return this.feeding.summary(actor, from, to);
  }

  // Declared with the other fixed paths; no ':id' route exists on this module.
  @Get('export.csv')
  @RequirePermissions(Perm.feeding.save)
  @UseGuards(PrintFreezeGuard)
  async exportCsv(@CurrentActor() actor: Actor, @Query('from') from: string, @Query('to') to: string): Promise<StreamableFile> {
    const csv = await this.feeding.exportCsv(actor, from, to);
    return new StreamableFile(Buffer.from(csv, 'utf8'), { type: 'text/csv', disposition: 'attachment; filename="feeding.csv"' });
  }

  @Get('report.pdf')
  @RequirePermissions(Perm.feeding.print)
  @UseGuards(PrintFreezeGuard)
  async report(@CurrentActor() actor: Actor, @Query('from') from: string, @Query('to') to: string): Promise<StreamableFile> {
    const buf = await this.feeding.reportPdf(actor, from, to);
    return new StreamableFile(buf, { type: 'application/pdf', disposition: 'inline; filename="feeding-report.pdf"' });
  }

  @Post('share')
  @RequirePermissions(Perm.feeding.share)
  share(@CurrentActor() actor: Actor, @Body() dto: FeedingShareDto) {
    return this.feeding.shareSummary(actor, dto);
  }
}
