import { BadRequestException, Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post, Put, Query, StreamableFile, UseGuards } from '@nestjs/common';
import { Actor, CurrentActor, RequirePermissions } from '../../common/decorators';
import { Perm } from '../../common/permissions';
import { PrintFreezeGuard } from '../billing/billing.guard';
import { BoardingService } from './boarding.service';
import { AllocateDto, BoardingShareDto, DATE_RE, DormitoryDto, ExeatDto, ReleaseDto, SaveRollDto, UpdateDormitoryDto } from './dto';

const dateOf = (value: string | undefined, name = 'date'): string => {
  if (!value || !DATE_RE.test(value)) throw new BadRequestException(`${name} must be a date as YYYY-MM-DD`);
  return value;
};

@Controller('boarding')
export class BoardingController {
  constructor(private readonly boarding: BoardingService) {}

  // ---- dormitories ----

  @Get('dormitories')
  @RequirePermissions(Perm.boarding.view)
  dormitories(@CurrentActor() actor: Actor, @Query('termId', new ParseUUIDPipe({ optional: true })) termId?: string) {
    return this.boarding.listDormitories(actor, termId);
  }

  @Post('dormitories')
  @RequirePermissions(Perm.boarding.edit)
  createDormitory(@CurrentActor() actor: Actor, @Body() dto: DormitoryDto) {
    return this.boarding.createDormitory(actor, dto);
  }

  @Patch('dormitories/:id')
  @RequirePermissions(Perm.boarding.edit)
  updateDormitory(@CurrentActor() actor: Actor, @Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateDormitoryDto) {
    return this.boarding.updateDormitory(actor, id, dto);
  }

  // ---- beds ----

  @Get('candidates')
  @RequirePermissions(Perm.boarding.view)
  candidates(@CurrentActor() actor: Actor, @Query('termId', new ParseUUIDPipe({ optional: true })) termId?: string) {
    return this.boarding.candidates(actor, termId);
  }

  @Get('places')
  @RequirePermissions(Perm.boarding.view)
  places(
    @CurrentActor() actor: Actor,
    @Query('termId', new ParseUUIDPipe({ optional: true })) termId?: string,
    @Query('dormitoryId', new ParseUUIDPipe({ optional: true })) dormitoryId?: string,
    @Query('includeReleased') includeReleased?: string,
  ) {
    return this.boarding.listPlaces(actor, { termId, dormitoryId, includeReleased: includeReleased === 'true' });
  }

  @Post('places')
  @RequirePermissions(Perm.boarding.edit)
  allocate(@CurrentActor() actor: Actor, @Body() dto: AllocateDto) {
    return this.boarding.allocate(actor, dto);
  }

  @Post('places/:id/release')
  @RequirePermissions(Perm.boarding.edit)
  release(@CurrentActor() actor: Actor, @Param('id', ParseUUIDPipe) id: string, @Body() dto: ReleaseDto) {
    return this.boarding.release(actor, id, dto);
  }

  // ---- roll ----

  @Get('roll')
  @RequirePermissions(Perm.boarding.view)
  roll(
    @CurrentActor() actor: Actor,
    @Query('date') date: string,
    @Query('termId', new ParseUUIDPipe({ optional: true })) termId?: string,
  ) {
    return this.boarding.getRoll(actor, dateOf(date), termId);
  }

  @Put('roll')
  @RequirePermissions(Perm.boarding.edit)
  saveRoll(@CurrentActor() actor: Actor, @Body() dto: SaveRollDto) {
    return this.boarding.saveRoll(actor, dto);
  }

  // Declared before any ':id' route so the path is not read as an id.
  @Get('roll/export.csv')
  @RequirePermissions(Perm.boarding.save)
  @UseGuards(PrintFreezeGuard)
  async rollCsv(@CurrentActor() actor: Actor, @Query('from') from: string, @Query('to') to: string): Promise<StreamableFile> {
    const csv = await this.boarding.rollCsv(actor, from, to);
    return new StreamableFile(Buffer.from(csv, 'utf8'), { type: 'text/csv', disposition: 'attachment; filename="boarding-roll.csv"' });
  }

  @Get('roll/print')
  @RequirePermissions(Perm.boarding.print)
  @UseGuards(PrintFreezeGuard)
  async rollPrint(
    @CurrentActor() actor: Actor,
    @Query('date') date: string,
    @Query('termId', new ParseUUIDPipe({ optional: true })) termId?: string,
  ): Promise<StreamableFile> {
    const d = dateOf(date);
    const buf = await this.boarding.rollPdf(actor, d, termId);
    return new StreamableFile(buf, { type: 'application/pdf', disposition: `inline; filename="boarding-roll-${d}.pdf"` });
  }

  @Post('roll/share')
  @RequirePermissions(Perm.boarding.share)
  shareRoll(@CurrentActor() actor: Actor, @Body() dto: BoardingShareDto) {
    return this.boarding.shareRoll(actor, dto);
  }

  // ---- exeats ----

  @Get('exeats')
  @RequirePermissions(Perm.boarding.view)
  exeats(
    @CurrentActor() actor: Actor,
    @Query('status') status?: string,
    @Query('learnerId', new ParseUUIDPipe({ optional: true })) learnerId?: string,
  ) {
    return this.boarding.listExeats(actor, { status, learnerId });
  }

  @Post('exeats')
  @RequirePermissions(Perm.boarding.edit)
  createExeat(@CurrentActor() actor: Actor, @Body() dto: ExeatDto) {
    return this.boarding.createExeat(actor, dto);
  }

  @Post('exeats/:id/approve')
  @RequirePermissions(Perm.boarding.edit)
  approve(@CurrentActor() actor: Actor, @Param('id', ParseUUIDPipe) id: string) {
    return this.boarding.decideExeat(actor, id, 'approved');
  }

  @Post('exeats/:id/decline')
  @RequirePermissions(Perm.boarding.edit)
  decline(@CurrentActor() actor: Actor, @Param('id', ParseUUIDPipe) id: string) {
    return this.boarding.decideExeat(actor, id, 'declined');
  }

  @Post('exeats/:id/notify')
  @RequirePermissions(Perm.boarding.message)
  notify(@CurrentActor() actor: Actor, @Param('id', ParseUUIDPipe) id: string) {
    return this.boarding.notifyExeat(actor, id);
  }
}
