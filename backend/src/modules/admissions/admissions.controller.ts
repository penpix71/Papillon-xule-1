import { Body, Controller, Delete, Get, Param, Patch, Post, Query } from '@nestjs/common';
import { Actor, CurrentActor, RequirePermissions } from '../../common/decorators';
import { Perm } from '../../common/permissions';
import { AdmissionsService } from './admissions.service';
import { ApproveApplicationDto, CreateApplicationDto, DocumentsDto, ReasonDto } from './dto';

@Controller('admissions')
export class AdmissionsController {
  constructor(private readonly admissions: AdmissionsService) {}

  @Post()
  @RequirePermissions(Perm.admissions.edit)
  create(@CurrentActor() actor: Actor, @Body() dto: CreateApplicationDto) {
    return this.admissions.create(actor, dto);
  }

  @Get()
  @RequirePermissions(Perm.admissions.view)
  list(@CurrentActor() actor: Actor, @Query('status') status?: string) {
    return this.admissions.list(actor, status);
  }

  @Get(':id')
  @RequirePermissions(Perm.admissions.view)
  getOne(@CurrentActor() actor: Actor, @Param('id') id: string) {
    return this.admissions.getOne(actor, id);
  }

  @Patch(':id/documents')
  @RequirePermissions(Perm.admissions.edit)
  documents(@CurrentActor() actor: Actor, @Param('id') id: string, @Body() dto: DocumentsDto) {
    return this.admissions.setDocuments(actor, id, dto);
  }

  @Post(':id/approve')
  @RequirePermissions(Perm.admissions.decide)
  approve(@CurrentActor() actor: Actor, @Param('id') id: string, @Body() dto: ApproveApplicationDto) {
    return this.admissions.approve(actor, id, dto);
  }

  @Post(':id/reject')
  @RequirePermissions(Perm.admissions.decide)
  reject(@CurrentActor() actor: Actor, @Param('id') id: string, @Body() dto: ReasonDto) {
    return this.admissions.reject(actor, id, dto);
  }

  @Delete(':id')
  @RequirePermissions(Perm.admissions.delete)
  remove(@CurrentActor() actor: Actor, @Param('id') id: string) {
    return this.admissions.remove(actor, id);
  }
}
