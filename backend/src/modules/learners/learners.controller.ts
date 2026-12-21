import { Body, Controller, Get, Param, Patch, Post, Put, Query, StreamableFile, UseGuards } from '@nestjs/common';
import { Actor, CurrentActor, RequirePermissions } from '../../common/decorators';
import { PrintFreezeGuard } from '../billing/billing.guard';
import { Perm } from '../../common/permissions';
import { LearnersService } from './learners.service';
import { AddGuardianDto, CreateLearnerDto, LearnerStatusDto, MedicalDto, TransferDto, UpdateGuardianDto, UpdateLearnerDto } from './dto';

@Controller('learners')
export class LearnersController {
  constructor(private readonly learners: LearnersService) {}

  @Get()
  @RequirePermissions(Perm.learners.view)
  list(
    @CurrentActor() actor: Actor,
    @Query('classId') classId?: string,
    @Query('q') q?: string,
    @Query('status') status?: string,
    @Query('page') page?: string,
    @Query('pageSize') pageSize?: string,
  ) {
    return this.learners.list(actor, {
      classId,
      q,
      status,
      page: page ? Number(page) : undefined,
      pageSize: pageSize ? Number(pageSize) : undefined,
    });
  }

  @Post()
  @RequirePermissions(Perm.learners.edit)
  create(@CurrentActor() actor: Actor, @Body() dto: CreateLearnerDto) {
    return this.learners.enrol(actor, dto).then((l) => this.learners.getOne(actor, l.id));
  }

  // Declared before ':id' so the path is not read as a learner id.
  @Get('export.csv')
  @RequirePermissions(Perm.learners.save)
  @UseGuards(PrintFreezeGuard)
  async exportCsv(@CurrentActor() actor: Actor): Promise<StreamableFile> {
    const csv = await this.learners.exportCsv(actor);
    return new StreamableFile(Buffer.from(csv, 'utf8'), { type: 'text/csv', disposition: 'attachment; filename="learners.csv"' });
  }

  @Get(':id')
  @RequirePermissions(Perm.learners.view)
  getOne(@CurrentActor() actor: Actor, @Param('id') id: string) {
    return this.learners.getOne(actor, id);
  }

  @Patch(':id')
  @RequirePermissions(Perm.learners.edit)
  update(@CurrentActor() actor: Actor, @Param('id') id: string, @Body() dto: UpdateLearnerDto) {
    return this.learners.update(actor, id, dto);
  }

  @Post(':id/transfer')
  @RequirePermissions(Perm.learners.edit)
  transfer(@CurrentActor() actor: Actor, @Param('id') id: string, @Body() dto: TransferDto) {
    return this.learners.transfer(actor, id, dto.classId);
  }

  @Patch(':id/status')
  @RequirePermissions(Perm.learners.edit)
  setStatus(@CurrentActor() actor: Actor, @Param('id') id: string, @Body() dto: LearnerStatusDto) {
    return this.learners.setStatus(actor, id, dto.status);
  }

  @Post(':id/guardians')
  @RequirePermissions(Perm.learners.edit)
  addGuardian(@CurrentActor() actor: Actor, @Param('id') id: string, @Body() dto: AddGuardianDto) {
    return this.learners.addGuardian(actor, id, dto);
  }

  @Patch(':id/guardians/:guardianId')
  @RequirePermissions(Perm.learners.edit)
  updateGuardian(
    @CurrentActor() actor: Actor,
    @Param('id') id: string,
    @Param('guardianId') guardianId: string,
    @Body() dto: UpdateGuardianDto,
  ) {
    return this.learners.updateGuardian(actor, id, guardianId, dto);
  }

  @Get(':id/medical')
  @RequirePermissions(Perm.medical.view)
  getMedical(@CurrentActor() actor: Actor, @Param('id') id: string) {
    return this.learners.getMedical(actor, id);
  }

  @Put(':id/medical')
  @RequirePermissions(Perm.medical.edit)
  putMedical(@CurrentActor() actor: Actor, @Param('id') id: string, @Body() dto: MedicalDto) {
    return this.learners.putMedical(actor, id, dto);
  }
}
