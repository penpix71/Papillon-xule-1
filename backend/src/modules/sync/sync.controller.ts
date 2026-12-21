import { Body, Controller, Post } from '@nestjs/common';
import { Actor, CurrentActor, RequirePermissions } from '../../common/decorators';
import { Perm } from '../../common/permissions';
import { SyncBatchDto } from './dto';
import { SyncService } from './sync.service';

@Controller('sync')
export class SyncController {
  constructor(private readonly sync: SyncService) {}

  @Post('batch')
  @RequirePermissions(Perm.sync.use)
  batch(@CurrentActor() actor: Actor, @Body() dto: SyncBatchDto) {
    return this.sync.batch(actor, dto.items);
  }
}
