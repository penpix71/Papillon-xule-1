import { Controller, Get, Query } from '@nestjs/common';
import { AuditService } from './audit.service';
import { CurrentActor, Actor, RequirePermissions } from '../decorators';
import { Perm } from '../permissions';

@Controller('audit')
export class AuditController {
  constructor(private readonly audit: AuditService) {}

  @Get()
  @RequirePermissions(Perm.audit.view)
  list(@CurrentActor() actor: Actor, @Query('table') table?: string, @Query('limit') limit?: string) {
    return this.audit.list(actor.schoolId, { table, limit: Number(limit ?? 100) });
  }
}
