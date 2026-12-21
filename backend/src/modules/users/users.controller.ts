import { Body, Controller, Get, Param, Patch, Post } from '@nestjs/common';
import { UsersService } from './users.service';
import { Actor, CurrentActor, RequirePermissions } from '../../common/decorators';
import { Perm } from '../../common/permissions';
import { AssignRolesDto, CreateUserDto, SetStatusDto } from './dto';

@Controller('users')
export class UsersController {
  constructor(private readonly users: UsersService) {}

  @Get()
  @RequirePermissions(Perm.users.view)
  list(@CurrentActor() actor: Actor) {
    return this.users.list(actor.schoolId);
  }

  @Post()
  @RequirePermissions(Perm.users.edit)
  create(@CurrentActor() actor: Actor, @Body() dto: CreateUserDto) {
    return this.users.create(actor, dto);
  }

  @Get(':id')
  @RequirePermissions(Perm.users.view)
  getOne(@CurrentActor() actor: Actor, @Param('id') id: string) {
    return this.users.getOne(actor.schoolId, id);
  }

  @Patch(':id/roles')
  @RequirePermissions(Perm.users.edit)
  assignRoles(@CurrentActor() actor: Actor, @Param('id') id: string, @Body() dto: AssignRolesDto) {
    return this.users.assignRoles(actor, id, dto);
  }

  @Patch(':id/status')
  @RequirePermissions(Perm.users.edit)
  setStatus(@CurrentActor() actor: Actor, @Param('id') id: string, @Body() dto: SetStatusDto) {
    return this.users.setStatus(actor, id, dto.status);
  }
}
