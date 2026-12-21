import { Body, Controller, Get, Param, Patch, Post, Query } from '@nestjs/common';
import { SchoolService } from './school.service';
import { Actor, CurrentActor, RequirePermissions } from '../../common/decorators';
import { Perm } from '../../common/permissions';
import { CreateAreaDto, CreateClassDto, CreateTermDto, CreateYearDto, GradeBandsDto, UpdateClassDto, UpdateSchoolDto } from './dto';

@Controller('school')
export class SchoolController {
  constructor(private readonly school: SchoolService) {}

  @Get()
  @RequirePermissions(Perm.school.view)
  getSchool(@CurrentActor() actor: Actor) {
    return this.school.getSchool(actor.schoolId);
  }

  @Patch()
  @RequirePermissions(Perm.school.edit)
  updateSchool(@CurrentActor() actor: Actor, @Body() dto: UpdateSchoolDto) {
    return this.school.updateSchool(actor, dto);
  }

  @Patch('grade-bands')
  @RequirePermissions(Perm.school.edit)
  setGradeBands(@CurrentActor() actor: Actor, @Body() dto: GradeBandsDto) {
    return this.school.setGradeBands(actor, dto);
  }

  @Get('years')
  @RequirePermissions(Perm.school.view)
  listYears(@CurrentActor() actor: Actor) {
    return this.school.listYears(actor.schoolId);
  }

  @Post('years')
  @RequirePermissions(Perm.school.edit)
  createYear(@CurrentActor() actor: Actor, @Body() dto: CreateYearDto) {
    return this.school.createYear(actor, dto);
  }

  @Get('terms')
  @RequirePermissions(Perm.school.view)
  listTerms(@CurrentActor() actor: Actor, @Query('yearId') yearId?: string) {
    return this.school.listTerms(actor.schoolId, yearId);
  }

  @Post('terms')
  @RequirePermissions(Perm.school.edit)
  createTerm(@CurrentActor() actor: Actor, @Body() dto: CreateTermDto) {
    return this.school.createTerm(actor, dto);
  }

  @Post('terms/:id/make-current')
  @RequirePermissions(Perm.school.edit)
  makeCurrent(@CurrentActor() actor: Actor, @Param('id') id: string) {
    return this.school.setCurrentTerm(actor, id);
  }

  @Get('classes')
  @RequirePermissions(Perm.school.view)
  listClasses(@CurrentActor() actor: Actor, @Query('level') level?: string) {
    return this.school.listClasses(actor.schoolId, level);
  }

  @Post('classes')
  @RequirePermissions(Perm.school.edit)
  createClass(@CurrentActor() actor: Actor, @Body() dto: CreateClassDto) {
    return this.school.createClass(actor, dto);
  }

  @Patch('classes/:id')
  @RequirePermissions(Perm.school.edit)
  updateClass(@CurrentActor() actor: Actor, @Param('id') id: string, @Body() dto: UpdateClassDto) {
    return this.school.updateClass(actor, id, dto);
  }

  @Get('learning-areas')
  @RequirePermissions(Perm.school.view)
  listAreas(@CurrentActor() actor: Actor) {
    return this.school.listAreas(actor.schoolId);
  }

  @Post('learning-areas')
  @RequirePermissions(Perm.school.edit)
  createArea(@CurrentActor() actor: Actor, @Body() dto: CreateAreaDto) {
    return this.school.createArea(actor, dto);
  }
}
