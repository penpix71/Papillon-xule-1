import { Controller, Get } from '@nestjs/common';
import { Actor, CurrentActor, RequirePermissions } from '../../common/decorators';
import { Perm } from '../../common/permissions';
import { DashboardService } from './dashboard.service';

@Controller('dashboard')
export class DashboardController {
  constructor(private readonly dashboard: DashboardService) {}

  @Get()
  @RequirePermissions(Perm.dashboard.view)
  summary(@CurrentActor() actor: Actor) {
    return this.dashboard.summary(actor);
  }
}
