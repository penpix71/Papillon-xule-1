import { Body, Controller, Get, Headers, Param, Post, Put, Query, Req, StreamableFile, UnauthorizedException, UseGuards } from '@nestjs/common';
import { Request } from 'express';
import { Actor, CurrentActor, Public, RequirePermissions } from '../../common/decorators';
import { PrintFreezeGuard } from '../billing/billing.guard';
import { config } from '../../config';
import { Perm } from '../../common/permissions';
import { FeesService } from './fees.service';
import { secretsMatch } from '../../common/secret';
import { GenerateInvoicesDto, MobileMoneyCallbackDto, RecordPaymentDto, UpsertStructureDto } from './dto';

@Controller('fees')
export class FeesController {
  constructor(private readonly fees: FeesService) {}

  @Get('structures')
  @RequirePermissions(Perm.fees.view)
  structures(@CurrentActor() actor: Actor, @Query('termId') termId?: string) {
    return this.fees.listStructures(actor, termId);
  }

  @Put('structures')
  @RequirePermissions(Perm.fees.edit)
  upsert(@CurrentActor() actor: Actor, @Body() dto: UpsertStructureDto) {
    return this.fees.upsertStructure(actor, dto);
  }

  @Post('invoices/generate')
  @RequirePermissions(Perm.fees.edit)
  generate(@CurrentActor() actor: Actor, @Body() dto: GenerateInvoicesDto) {
    return this.fees.generateInvoices(actor, dto);
  }

  @Get('invoices')
  @RequirePermissions(Perm.fees.view)
  invoices(
    @CurrentActor() actor: Actor,
    @Query('termId') termId?: string,
    @Query('classId') classId?: string,
    @Query('status') status?: string,
  ) {
    return this.fees.listInvoices(actor, { termId, classId, status });
  }

  @Get('invoices/:id')
  @RequirePermissions(Perm.fees.view)
  invoice(@CurrentActor() actor: Actor, @Param('id') id: string) {
    return this.fees.getInvoice(actor, id);
  }

  @Post('payments')
  @RequirePermissions(Perm.fees.record)
  record(@CurrentActor() actor: Actor, @Body() dto: RecordPaymentDto) {
    return this.fees.recordPayment(actor, dto);
  }

  @Get('payments')
  @RequirePermissions(Perm.fees.view)
  payments(@CurrentActor() actor: Actor, @Query('learnerId') learnerId?: string, @Query('termId') termId?: string) {
    return this.fees.listPayments(actor, { learnerId, termId });
  }

  @Get('payments/:id/receipt')
  @RequirePermissions(Perm.fees.print)
  @UseGuards(PrintFreezeGuard)
  async receipt(@CurrentActor() actor: Actor, @Param('id') id: string): Promise<StreamableFile> {
    const buf = await this.fees.receiptPdf(actor, id);
    return new StreamableFile(buf, { type: 'application/pdf', disposition: `inline; filename="receipt-${id}.pdf"` });
  }

  // Called by MTN MoMo and Airtel Money. Protected by a shared secret header, not a user login.
  @Public()
  @Post('callbacks/:provider')
  async callback(
    @Headers('x-callback-secret') secret: string | undefined,
    @Param('provider') provider: string,
    @Body() dto: MobileMoneyCallbackDto,
    @Req() req: Request,
  ) {
    if (!secretsMatch(secret, config.callbackSecret)) throw new UnauthorizedException('Bad callback secret');
    if (provider !== 'mtn_momo' && provider !== 'airtel_money') throw new UnauthorizedException('Unknown provider');
    return this.fees.mobileMoneyCallback(provider, dto, req.ip ?? null);
  }
}
