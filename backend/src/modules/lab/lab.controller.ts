import { Body, Controller, Get, Param, Patch, Post, Query, StreamableFile, UseGuards } from '@nestjs/common';
import { Actor, CurrentActor, RequirePermissions } from '../../common/decorators';
import { Perm } from '../../common/permissions';
import { PrintFreezeGuard } from '../billing/billing.guard';
import { LabService } from './lab.service';
import { CountLabDto, CreateLabItemDto, CreatePracticalDto, LabMoveDto, ReceiveLabDto, ShareRecordDto, UpdateLabItemDto, UpdatePracticalDto } from './dto';

@Controller('lab')
export class LabController {
  constructor(private readonly lab: LabService) {}

  @Get('items')
  @RequirePermissions(Perm.lab.view)
  items(@CurrentActor() actor: Actor, @Query('q') q?: string, @Query('low') low?: string) {
    return this.lab.listItems(actor, q, low === 'true');
  }

  // Declared before the 'items/:id' routes so the path is not read as an item id.
  @Get('items/export.csv')
  @RequirePermissions(Perm.lab.save)
  @UseGuards(PrintFreezeGuard)
  async exportItems(@CurrentActor() actor: Actor): Promise<StreamableFile> {
    const csv = await this.lab.exportItemsCsv(actor);
    return new StreamableFile(Buffer.from(csv, 'utf8'), { type: 'text/csv; charset=utf-8', disposition: 'attachment; filename="lab-stock.csv"' });
  }

  @Post('items')
  @RequirePermissions(Perm.lab.edit)
  createItem(@CurrentActor() actor: Actor, @Body() dto: CreateLabItemDto) {
    return this.lab.createItem(actor, dto);
  }

  @Patch('items/:id')
  @RequirePermissions(Perm.lab.edit)
  updateItem(@CurrentActor() actor: Actor, @Param('id') id: string, @Body() dto: UpdateLabItemDto) {
    return this.lab.updateItem(actor, id, dto);
  }

  @Post('items/:id/receive')
  @RequirePermissions(Perm.lab.edit)
  receive(@CurrentActor() actor: Actor, @Param('id') id: string, @Body() dto: ReceiveLabDto) {
    return this.lab.receive(actor, id, dto);
  }

  @Post('items/:id/count')
  @RequirePermissions(Perm.lab.edit)
  count(@CurrentActor() actor: Actor, @Param('id') id: string, @Body() dto: CountLabDto) {
    return this.lab.count(actor, id, dto);
  }

  @Post('items/:id/issue')
  @RequirePermissions(Perm.lab.edit)
  issue(@CurrentActor() actor: Actor, @Param('id') id: string, @Body() dto: LabMoveDto) {
    return this.lab.issueToPractical(actor, id, dto);
  }

  @Post('items/:id/return')
  @RequirePermissions(Perm.lab.edit)
  returnItem(@CurrentActor() actor: Actor, @Param('id') id: string, @Body() dto: LabMoveDto) {
    return this.lab.returnFromPractical(actor, id, dto);
  }

  @Get('movements')
  @RequirePermissions(Perm.lab.view)
  movements(@CurrentActor() actor: Actor, @Query('itemId') itemId?: string) {
    return this.lab.movementsFor(actor, itemId);
  }

  @Get('stock.pdf')
  @RequirePermissions(Perm.lab.print)
  @UseGuards(PrintFreezeGuard)
  async stockPdf(@CurrentActor() actor: Actor): Promise<StreamableFile> {
    const buf = await this.lab.stockPdf(actor);
    return new StreamableFile(buf, { type: 'application/pdf', disposition: 'inline; filename="lab-stock.pdf"' });
  }

  @Get('practicals')
  @RequirePermissions(Perm.lab.view)
  practicals(@CurrentActor() actor: Actor) {
    return this.lab.listPracticals(actor);
  }

  @Post('practicals')
  @RequirePermissions(Perm.lab.edit)
  createPractical(@CurrentActor() actor: Actor, @Body() dto: CreatePracticalDto) {
    return this.lab.createPractical(actor, dto);
  }

  @Get('practicals/:id')
  @RequirePermissions(Perm.lab.view)
  practical(@CurrentActor() actor: Actor, @Param('id') id: string) {
    return this.lab.practicalDetail(actor, id);
  }

  @Patch('practicals/:id')
  @RequirePermissions(Perm.lab.edit)
  updatePractical(@CurrentActor() actor: Actor, @Param('id') id: string, @Body() dto: UpdatePracticalDto) {
    return this.lab.updatePractical(actor, id, dto);
  }

  @Post('practicals/:id/share')
  @RequirePermissions(Perm.lab.share)
  sharePractical(@CurrentActor() actor: Actor, @Param('id') id: string, @Body() dto: ShareRecordDto) {
    return this.lab.sharePractical(actor, id, dto);
  }
}
