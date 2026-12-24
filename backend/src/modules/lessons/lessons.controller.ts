import { Body, Controller, Delete, Get, Param, Patch, Post, Query, StreamableFile, UseGuards } from '@nestjs/common';
import { Actor, CurrentActor, RequirePermissions } from '../../common/decorators';
import { Perm } from '../../common/permissions';
import { PrintFreezeGuard } from '../billing/billing.guard';
import { LessonsService } from './lessons.service';
import { CreatePlanDto, ExportQueryDto, PlanQueryDto, ReturnPlanDto, SharePlanDto, UpdatePlanDto } from './dto';

@Controller('lessons')
export class LessonsController {
  constructor(private readonly lessons: LessonsService) {}

  @Get('plans')
  @RequirePermissions(Perm.lessons.view)
  list(@CurrentActor() actor: Actor, @Query() q: PlanQueryDto) {
    return this.lessons.list(actor, q);
  }

  @Post('plans')
  @RequirePermissions(Perm.lessons.edit)
  create(@CurrentActor() actor: Actor, @Body() dto: CreatePlanDto) {
    return this.lessons.create(actor, dto);
  }

  // Declared before ':id' so the path is not read as an id.
  @Get('export.csv')
  @RequirePermissions(Perm.lessons.save)
  @UseGuards(PrintFreezeGuard)
  async exportCsv(@CurrentActor() actor: Actor, @Query() q: ExportQueryDto): Promise<StreamableFile> {
    const csv = await this.lessons.exportCsv(actor, q);
    return new StreamableFile(Buffer.from(csv, 'utf8'), { type: 'text/csv', disposition: 'attachment; filename="lesson-plans.csv"' });
  }

  @Get('plans/:id')
  @RequirePermissions(Perm.lessons.view)
  getOne(@CurrentActor() actor: Actor, @Param('id') id: string) {
    return this.lessons.getOne(actor, id);
  }

  @Patch('plans/:id')
  @RequirePermissions(Perm.lessons.edit)
  update(@CurrentActor() actor: Actor, @Param('id') id: string, @Body() dto: UpdatePlanDto) {
    return this.lessons.update(actor, id, dto);
  }

  @Delete('plans/:id')
  @RequirePermissions(Perm.lessons.edit)
  remove(@CurrentActor() actor: Actor, @Param('id') id: string) {
    return this.lessons.remove(actor, id);
  }

  @Post('plans/:id/submit')
  @RequirePermissions(Perm.lessons.edit)
  submit(@CurrentActor() actor: Actor, @Param('id') id: string) {
    return this.lessons.submit(actor, id);
  }

  @Post('plans/:id/reopen')
  @RequirePermissions(Perm.lessons.edit)
  reopen(@CurrentActor() actor: Actor, @Param('id') id: string) {
    return this.lessons.reopen(actor, id);
  }

  @Post('plans/:id/approve')
  @RequirePermissions(Perm.lessons.approve)
  approve(@CurrentActor() actor: Actor, @Param('id') id: string) {
    return this.lessons.approve(actor, id);
  }

  @Post('plans/:id/return')
  @RequirePermissions(Perm.lessons.approve)
  returnPlan(@CurrentActor() actor: Actor, @Param('id') id: string, @Body() dto: ReturnPlanDto) {
    return this.lessons.returnPlan(actor, id, dto);
  }

  @Get('plans/:id/print')
  @RequirePermissions(Perm.lessons.print)
  @UseGuards(PrintFreezeGuard)
  async print(@CurrentActor() actor: Actor, @Param('id') id: string): Promise<StreamableFile> {
    const buf = await this.lessons.print(actor, id);
    return new StreamableFile(buf, { type: 'application/pdf', disposition: `inline; filename="lesson-plan-${id}.pdf"` });
  }

  @Post('plans/:id/share')
  @RequirePermissions(Perm.lessons.share)
  share(@CurrentActor() actor: Actor, @Param('id') id: string, @Body() dto: SharePlanDto) {
    return this.lessons.share(actor, id, dto);
  }
}
