import { Body, Controller, Delete, Get, Param, ParseUUIDPipe, Patch, Post, Put, StreamableFile, UseGuards } from '@nestjs/common';
import { Actor, CurrentActor, RequirePermissions } from '../../common/decorators';
import { PrintFreezeGuard } from '../billing/billing.guard';
import { Perm } from '../../common/permissions';
import { AddCandidateDto, CreateBatchDto, SetSubjectsDto, SubmitDto, UpdateCandidateDto } from './dto';
import { EXAM_LEVELS, UNEB_EXAMS } from './uneb.entities';
import { UnebService } from './uneb.service';

@Controller('uneb')
export class UnebController {
  constructor(private readonly uneb: UnebService) {}

  @Get('exams')
  @RequirePermissions(Perm.uneb.view)
  exams() {
    return EXAM_LEVELS.map((level) => ({ level, ...UNEB_EXAMS[level] }));
  }

  @Get('batches')
  @RequirePermissions(Perm.uneb.view)
  list(@CurrentActor() actor: Actor) {
    return this.uneb.listBatches(actor);
  }

  @Post('batches')
  @RequirePermissions(Perm.uneb.edit)
  create(@CurrentActor() actor: Actor, @Body() dto: CreateBatchDto) {
    return this.uneb.createBatch(actor, dto);
  }

  @Get('batches/:id')
  @RequirePermissions(Perm.uneb.view)
  getOne(@CurrentActor() actor: Actor, @Param('id', ParseUUIDPipe) id: string) {
    return this.uneb.getBatch(actor, id);
  }

  @Post('batches/:id/candidates')
  @RequirePermissions(Perm.uneb.edit)
  addCandidate(@CurrentActor() actor: Actor, @Param('id', ParseUUIDPipe) id: string, @Body() dto: AddCandidateDto) {
    return this.uneb.addCandidate(actor, id, dto);
  }

  @Patch('candidates/:id')
  @RequirePermissions(Perm.uneb.edit)
  updateCandidate(@CurrentActor() actor: Actor, @Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateCandidateDto) {
    return this.uneb.updateCandidate(actor, id, dto);
  }

  @Put('candidates/:id/subjects')
  @RequirePermissions(Perm.uneb.edit)
  setSubjects(@CurrentActor() actor: Actor, @Param('id', ParseUUIDPipe) id: string, @Body() dto: SetSubjectsDto) {
    return this.uneb.setSubjects(actor, id, dto);
  }

  @Delete('candidates/:id')
  @RequirePermissions(Perm.uneb.edit)
  removeCandidate(@CurrentActor() actor: Actor, @Param('id', ParseUUIDPipe) id: string) {
    return this.uneb.removeCandidate(actor, id);
  }

  @Post('batches/:id/submit')
  @RequirePermissions(Perm.uneb.submit)
  submit(@CurrentActor() actor: Actor, @Param('id', ParseUUIDPipe) id: string, @Body() dto: SubmitDto) {
    return this.uneb.submit(actor, id, dto);
  }

  @Get('batches/:id/candidates.pdf')
  @RequirePermissions(Perm.uneb.print)
  @UseGuards(PrintFreezeGuard)
  async pdf(@CurrentActor() actor: Actor, @Param('id', ParseUUIDPipe) id: string): Promise<StreamableFile> {
    const buf = await this.uneb.pdf(actor, id);
    return new StreamableFile(buf, { type: 'application/pdf', disposition: `inline; filename="uneb-candidates-${id}.pdf"` });
  }

  @Get('batches/:id/candidates.csv')
  @RequirePermissions(Perm.uneb.save)
  @UseGuards(PrintFreezeGuard)
  async csv(@CurrentActor() actor: Actor, @Param('id', ParseUUIDPipe) id: string): Promise<StreamableFile> {
    const csv = await this.uneb.csv(actor, id);
    return new StreamableFile(Buffer.from(csv, 'utf8'), { type: 'text/csv', disposition: `attachment; filename="uneb-candidates-${id}.csv"` });
  }
}
