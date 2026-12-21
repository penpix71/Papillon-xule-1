import { Body, Controller, Get, Put } from '@nestjs/common';
import { Actor, CurrentActor, RequirePermissions } from '../decorators';
import { Perm } from '../permissions';
import { AccessService } from './access.service';
import { SetGrantsDto } from './dto';

// The admin screen. Viewing needs users.view. Changing anything needs users.edit.
@Controller('access')
export class AccessController {
  constructor(private readonly access: AccessService) {}

  @Get('matrix')
  @RequirePermissions(Perm.users.view)
  matrix(@CurrentActor() actor: Actor) {
    return this.access.matrix(actor.schoolId);
  }

  @Put('grants')
  @RequirePermissions(Perm.users.edit)
  setGrants(@CurrentActor() actor: Actor, @Body() dto: SetGrantsDto) {
    return this.access.setGrants(actor, dto.changes);
  }
}
