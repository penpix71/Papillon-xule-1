import { Body, Controller, Get, Param, Patch, Post, Query, StreamableFile, UseGuards } from '@nestjs/common';
import { Actor, CurrentActor, RequirePermissions } from '../../common/decorators';
import { Perm } from '../../common/permissions';
import { PrintFreezeGuard } from '../billing/billing.guard';
import { StoreService } from './store.service';
import {
  AdjustStoreDto,
  ApproveRequisitionDto,
  CreateRequisitionDto,
  CreateStoreItemDto,
  ReceiveStoreDto,
  RejectRequisitionDto,
  ShareRecordDto,
  UpdateStoreItemDto,
} from './dto';

@Controller('store')
export class StoreController {
  constructor(private readonly store: StoreService) {}

  @Get('items')
  @RequirePermissions(Perm.store.view)
  items(@CurrentActor() actor: Actor, @Query('q') q?: string, @Query('low') low?: string) {
    return this.store.listItems(actor, q, low === 'true');
  }

  // Declared before the 'items/:id' routes so the path is not read as an item id.
  @Get('items/export.csv')
  @RequirePermissions(Perm.store.save)
  @UseGuards(PrintFreezeGuard)
  async exportItems(@CurrentActor() actor: Actor): Promise<StreamableFile> {
    const csv = await this.store.exportItemsCsv(actor);
    return new StreamableFile(Buffer.from(csv, 'utf8'), { type: 'text/csv; charset=utf-8', disposition: 'attachment; filename="store-stock.csv"' });
  }

  @Post('items')
  @RequirePermissions(Perm.store.edit)
  createItem(@CurrentActor() actor: Actor, @Body() dto: CreateStoreItemDto) {
    return this.store.createItem(actor, dto);
  }

  @Patch('items/:id')
  @RequirePermissions(Perm.store.edit)
  updateItem(@CurrentActor() actor: Actor, @Param('id') id: string, @Body() dto: UpdateStoreItemDto) {
    return this.store.updateItem(actor, id, dto);
  }

  @Post('items/:id/receive')
  @RequirePermissions(Perm.store.edit)
  receive(@CurrentActor() actor: Actor, @Param('id') id: string, @Body() dto: ReceiveStoreDto) {
    return this.store.receive(actor, id, dto);
  }

  @Post('items/:id/adjust')
  @RequirePermissions(Perm.store.approve)
  adjust(@CurrentActor() actor: Actor, @Param('id') id: string, @Body() dto: AdjustStoreDto) {
    return this.store.adjust(actor, id, dto);
  }

  @Get('movements')
  @RequirePermissions(Perm.store.view)
  movements(@CurrentActor() actor: Actor, @Query('itemId') itemId?: string) {
    return this.store.movementsFor(actor, itemId);
  }

  @Get('stock.pdf')
  @RequirePermissions(Perm.store.print)
  @UseGuards(PrintFreezeGuard)
  async stockPdf(@CurrentActor() actor: Actor): Promise<StreamableFile> {
    const buf = await this.store.stockPdf(actor);
    return new StreamableFile(buf, { type: 'application/pdf', disposition: 'inline; filename="store-stock.pdf"' });
  }

  @Get('requisitions')
  @RequirePermissions(Perm.store.view)
  requisitions(@CurrentActor() actor: Actor, @Query('status') status?: string) {
    return this.store.listRequisitions(actor, status);
  }

  @Post('requisitions')
  @RequirePermissions(Perm.store.edit)
  createRequisition(@CurrentActor() actor: Actor, @Body() dto: CreateRequisitionDto) {
    return this.store.createRequisition(actor, dto);
  }

  @Get('requisitions/:id')
  @RequirePermissions(Perm.store.view)
  requisition(@CurrentActor() actor: Actor, @Param('id') id: string) {
    return this.store.getRequisition(actor, id);
  }

  @Get('requisitions/:id/slip.pdf')
  @RequirePermissions(Perm.store.print)
  @UseGuards(PrintFreezeGuard)
  async slip(@CurrentActor() actor: Actor, @Param('id') id: string): Promise<StreamableFile> {
    const buf = await this.store.requisitionSlipPdf(actor, id);
    return new StreamableFile(buf, { type: 'application/pdf', disposition: 'inline; filename="requisition-slip.pdf"' });
  }

  @Post('requisitions/:id/approve')
  @RequirePermissions(Perm.store.approve)
  approve(@CurrentActor() actor: Actor, @Param('id') id: string, @Body() dto: ApproveRequisitionDto) {
    return this.store.approve(actor, id, dto);
  }

  @Post('requisitions/:id/reject')
  @RequirePermissions(Perm.store.approve)
  reject(@CurrentActor() actor: Actor, @Param('id') id: string, @Body() dto: RejectRequisitionDto) {
    return this.store.reject(actor, id, dto);
  }

  @Post('requisitions/:id/share')
  @RequirePermissions(Perm.store.share)
  share(@CurrentActor() actor: Actor, @Param('id') id: string, @Body() dto: ShareRecordDto) {
    return this.store.shareRequisition(actor, id, dto);
  }
}
