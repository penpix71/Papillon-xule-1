import { Body, Controller, Get, Put, Query } from '@nestjs/common';
import { Actor, CurrentActor, RequirePermissions } from '../../common/decorators';
import { Perm } from '../../common/permissions';
import { AttendanceService } from './attendance.service';
import { SaveRegisterDto } from './dto';

@Controller('attendance')
export class AttendanceController {
  constructor(private readonly attendance: AttendanceService) {}

  @Get('register')
  @RequirePermissions(Perm.attendance.view)
  register(@CurrentActor() actor: Actor, @Query('classId') classId: string, @Query('date') date: string) {
    return this.attendance.register(actor, classId, date);
  }

  @Put('register')
  @RequirePermissions(Perm.attendance.edit)
  save(@CurrentActor() actor: Actor, @Body() dto: SaveRegisterDto) {
    return this.attendance.saveRegister(actor, dto);
  }
}
