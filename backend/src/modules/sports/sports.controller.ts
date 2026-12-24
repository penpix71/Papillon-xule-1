import { Body, Controller, Delete, Get, Param, Patch, Post, Query, StreamableFile, UseGuards } from '@nestjs/common';
import { Actor, CurrentActor, RequirePermissions } from '../../common/decorators';
import { Perm } from '../../common/permissions';
import { PrintFreezeGuard } from '../billing/billing.guard';
import { SportsService } from './sports.service';
import { AddMemberDto, CreateFixtureDto, CreateTeamDto, MessageTeamDto, ShareRecordDto, UpdateFixtureDto, UpdateTeamDto } from './dto';

@Controller('sports')
export class SportsController {
  constructor(private readonly sports: SportsService) {}

  @Get('teams')
  @RequirePermissions(Perm.sports.view)
  teams(@CurrentActor() actor: Actor) {
    return this.sports.listTeams(actor);
  }

  @Post('teams')
  @RequirePermissions(Perm.sports.edit)
  createTeam(@CurrentActor() actor: Actor, @Body() dto: CreateTeamDto) {
    return this.sports.createTeam(actor, dto);
  }

  @Patch('teams/:id')
  @RequirePermissions(Perm.sports.edit)
  updateTeam(@CurrentActor() actor: Actor, @Param('id') id: string, @Body() dto: UpdateTeamDto) {
    return this.sports.updateTeam(actor, id, dto);
  }

  @Get('teams/:id/members')
  @RequirePermissions(Perm.sports.view)
  members(@CurrentActor() actor: Actor, @Param('id') id: string) {
    return this.sports.listMembers(actor, id);
  }

  @Post('teams/:id/members')
  @RequirePermissions(Perm.sports.edit)
  addMember(@CurrentActor() actor: Actor, @Param('id') id: string, @Body() dto: AddMemberDto) {
    return this.sports.addMember(actor, id, dto);
  }

  @Delete('teams/:id/members/:learnerId')
  @RequirePermissions(Perm.sports.edit)
  removeMember(@CurrentActor() actor: Actor, @Param('id') id: string, @Param('learnerId') learnerId: string) {
    return this.sports.removeMember(actor, id, learnerId);
  }

  @Post('teams/:id/message')
  @RequirePermissions(Perm.sports.message)
  message(@CurrentActor() actor: Actor, @Param('id') id: string, @Body() dto: MessageTeamDto) {
    return this.sports.messageTeam(actor, id, dto);
  }

  @Get('teams/:id/roster.pdf')
  @RequirePermissions(Perm.sports.print)
  @UseGuards(PrintFreezeGuard)
  async roster(@CurrentActor() actor: Actor, @Param('id') id: string): Promise<StreamableFile> {
    const buf = await this.sports.rosterPdf(actor, id);
    return new StreamableFile(buf, { type: 'application/pdf', disposition: 'inline; filename="team-roster.pdf"' });
  }

  @Post('teams/:id/share')
  @RequirePermissions(Perm.sports.share)
  shareTeam(@CurrentActor() actor: Actor, @Param('id') id: string, @Body() dto: ShareRecordDto) {
    return this.sports.shareTeam(actor, id, dto);
  }

  @Post('teams/:id/fixtures')
  @RequirePermissions(Perm.sports.edit)
  createFixture(@CurrentActor() actor: Actor, @Param('id') id: string, @Body() dto: CreateFixtureDto) {
    return this.sports.createFixture(actor, id, dto);
  }

  @Get('fixtures')
  @RequirePermissions(Perm.sports.view)
  fixtures(@CurrentActor() actor: Actor, @Query('teamId') teamId?: string) {
    return this.sports.listFixtures(actor, teamId);
  }

  // Declared before the 'fixtures/:id' routes so the path is not read as a fixture id.
  @Get('fixtures/export.csv')
  @RequirePermissions(Perm.sports.save)
  @UseGuards(PrintFreezeGuard)
  async exportFixtures(@CurrentActor() actor: Actor): Promise<StreamableFile> {
    const csv = await this.sports.fixturesCsv(actor);
    return new StreamableFile(Buffer.from(csv, 'utf8'), { type: 'text/csv; charset=utf-8', disposition: 'attachment; filename="fixtures.csv"' });
  }

  @Patch('fixtures/:id')
  @RequirePermissions(Perm.sports.edit)
  updateFixture(@CurrentActor() actor: Actor, @Param('id') id: string, @Body() dto: UpdateFixtureDto) {
    return this.sports.updateFixture(actor, id, dto);
  }
}
