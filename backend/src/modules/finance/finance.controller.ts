import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Post,
  Query,
  StreamableFile,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { createReadStream } from 'fs';
import { diskStorage } from 'multer';
import { randomUUID } from 'crypto';
import { extname } from 'path';
import { Actor, CurrentActor, RequirePermissions } from '../../common/decorators';
import { config } from '../../config';
import { Perm } from '../../common/permissions';
import { FinanceService, UploadedReceipt } from './finance.service';
import { CreateExpenseDto, PayDto, ReasonDto } from './dto';

const receiptUpload = FileInterceptor('receipt', {
  storage: diskStorage({
    destination: config.uploadDir,
    filename: (_req, file, cb) => cb(null, `${randomUUID()}${extname(file.originalname).toLowerCase()}`),
  }),
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => cb(null, ['image/jpeg', 'image/png', 'application/pdf'].includes(file.mimetype)),
});

@Controller('finance/expenses')
export class FinanceController {
  constructor(private readonly finance: FinanceService) {}

  @Post()
  @RequirePermissions(Perm.expenses.edit)
  @UseInterceptors(receiptUpload)
  submit(@CurrentActor() actor: Actor, @Body() dto: CreateExpenseDto, @UploadedFile() receipt?: UploadedReceipt) {
    return this.finance.submit(actor, dto, receipt);
  }

  @Get('mine')
  @RequirePermissions(Perm.expenses.edit)
  mine(@CurrentActor() actor: Actor) {
    return this.finance.mine(actor);
  }

  @Get()
  @RequirePermissions(Perm.expenses.view)
  list(@CurrentActor() actor: Actor, @Query('status') status?: string) {
    return this.finance.list(actor, status);
  }

  @Post(':id/resubmit')
  @RequirePermissions(Perm.expenses.edit)
  resubmit(@CurrentActor() actor: Actor, @Param('id') id: string) {
    return this.finance.resubmit(actor, id);
  }

  @Post(':id/bursar-approve')
  @RequirePermissions(Perm.expenses.approve)
  bursarApprove(@CurrentActor() actor: Actor, @Param('id') id: string) {
    return this.finance.bursarApprove(actor, id);
  }

  @Post(':id/head-approve')
  @RequirePermissions(Perm.expenses.approve)
  headApprove(@CurrentActor() actor: Actor, @Param('id') id: string) {
    return this.finance.headApprove(actor, id);
  }

  @Post(':id/pay')
  @RequirePermissions(Perm.expenses.pay)
  pay(@CurrentActor() actor: Actor, @Param('id') id: string, @Body() dto: PayDto) {
    return this.finance.markPaid(actor, id, dto.reference);
  }

  @Post(':id/return')
  @RequirePermissions(Perm.expenses.approve)
  return(@CurrentActor() actor: Actor, @Param('id') id: string, @Body() dto: ReasonDto) {
    return this.finance.returnToSubmitter(actor, id, dto.reason);
  }

  @Post(':id/reject')
  @RequirePermissions(Perm.expenses.approve)
  reject(@CurrentActor() actor: Actor, @Param('id') id: string, @Body() dto: ReasonDto) {
    return this.finance.reject(actor, id, dto.reason);
  }

  @Delete(':id')
  @RequirePermissions(Perm.expenses.delete)
  remove(@CurrentActor() actor: Actor, @Param('id') id: string) {
    return this.finance.remove(actor, id);
  }

  @Get(':id/receipt')
  @RequirePermissions(Perm.expenses.view)
  async receipt(@CurrentActor() actor: Actor, @Param('id') id: string): Promise<StreamableFile> {
    const { path, name } = await this.finance.receiptPath(actor, id);
    return new StreamableFile(createReadStream(path), { disposition: `attachment; filename="${name.replace(/"/g, '')}"` });
  }
}
