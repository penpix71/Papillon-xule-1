import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import { AuditService } from '../../common/audit/audit.service';
import { Actor } from '../../common/decorators';
import { renderPdf } from '../../common/pdf';
import { Perm, requirePermission } from '../../common/permissions';
import { todayIso } from '../../common/util';
import { pdfHeading, pdfTable } from '../library/library.pdf';
import { MessagingService } from '../messaging/messaging.service';
import { Guardian, Learner } from '../learners/learner.entities';
import { SchoolService } from '../school/school.service';
import { SportsFixture, SportsMember, SportsTeam } from './sports.entities';
import { AddMemberDto, CreateFixtureDto, CreateTeamDto, MessageTeamDto, ShareRecordDto, UpdateFixtureDto, UpdateTeamDto } from './dto';

const isUnique = (e: unknown) => (e as { code?: string }).code === '23505';
const csvCell = (v: unknown) => {
  const s = v === null || v === undefined ? '' : String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
const scoreText = (f: SportsFixture) => (f.status === 'played' && f.ourScore !== null && f.theirScore !== null ? `${f.ourScore}-${f.theirScore}` : '—');

@Injectable()
export class SportsService {
  constructor(
    @InjectRepository(SportsTeam) private readonly teams: Repository<SportsTeam>,
    @InjectRepository(SportsMember) private readonly members: Repository<SportsMember>,
    @InjectRepository(SportsFixture) private readonly fixtures: Repository<SportsFixture>,
    @InjectRepository(Learner) private readonly learners: Repository<Learner>,
    @InjectRepository(Guardian) private readonly guardians: Repository<Guardian>,
    private readonly school: SchoolService,
    private readonly audit: AuditService,
    private readonly messaging: MessagingService,
  ) {}

  private async findTeam(schoolId: string, id: string): Promise<SportsTeam> {
    const team = await this.teams.findOne({ where: { id, schoolId } });
    if (!team) throw new NotFoundException('Team not found');
    return team;
  }

  // ---- Teams -----------------------------------------------------------

  async listTeams(actor: Actor) {
    requirePermission(actor, Perm.sports.view);
    const rows = await this.teams.find({ where: { schoolId: actor.schoolId }, order: { name: 'ASC' } });
    const counts = await Promise.all(rows.map((t) => this.members.count({ where: { schoolId: actor.schoolId, teamId: t.id } })));
    return rows.map((t, i) => ({ ...t, memberCount: counts[i] }));
  }

  async createTeam(actor: Actor, dto: CreateTeamDto) {
    requirePermission(actor, Perm.sports.edit);
    try {
      return await this.teams.manager.transaction(async (m) => {
        const row = await m.getRepository(SportsTeam).save(
          m.getRepository(SportsTeam).create({
            schoolId: actor.schoolId,
            name: dto.name.trim(),
            sport: dto.sport.trim(),
            coach: dto.coach?.trim() || null,
            notes: dto.notes?.trim() || null,
          }),
        );
        await this.audit.record(actor, { action: 'create', table: 'sports_teams', recordId: row.id, newValue: { name: row.name, sport: row.sport, coach: row.coach } }, m);
        return row;
      });
    } catch (e) {
      if (isUnique(e)) throw new ConflictException('A team with this name already exists');
      throw e;
    }
  }

  async updateTeam(actor: Actor, id: string, dto: UpdateTeamDto) {
    requirePermission(actor, Perm.sports.edit);
    const team = await this.findTeam(actor.schoolId, id);
    const before = { name: team.name, sport: team.sport, coach: team.coach, notes: team.notes };
    if (dto.name != null) team.name = dto.name.trim();
    if (dto.sport != null) team.sport = dto.sport.trim();
    if (dto.coach != null) team.coach = dto.coach.trim() || null;
    if (dto.notes != null) team.notes = dto.notes.trim() || null;
    try {
      return await this.teams.manager.transaction(async (m) => {
        const saved = await m.getRepository(SportsTeam).save(team);
        await this.audit.record(actor, { action: 'update', table: 'sports_teams', recordId: id, oldValue: before, newValue: { name: saved.name, sport: saved.sport, coach: saved.coach, notes: saved.notes } }, m);
        return saved;
      });
    } catch (e) {
      if (isUnique(e)) throw new ConflictException('A team with this name already exists');
      throw e;
    }
  }

  // ---- Members ---------------------------------------------------------

  // The roster: name, admission number, class and position of each member.
  private async roster(schoolId: string, teamId: string) {
    const links = await this.members.find({ where: { schoolId, teamId }, order: { createdAt: 'ASC' } });
    if (links.length === 0) return [];
    const pupils = await this.learners.find({ where: { schoolId, id: In(links.map((l) => l.learnerId)) } });
    const byId = new Map(pupils.map((p) => [p.id, p]));
    const classNames = new Map((await this.school.listClasses(schoolId)).map((c) => [c.id, c.name]));
    return links
      .map((l) => {
        const p = byId.get(l.learnerId);
        return {
          id: l.id,
          learnerId: l.learnerId,
          position: l.position,
          name: p ? `${p.lastName} ${p.firstName}` : '',
          admissionNo: p?.admissionNo ?? '',
          className: p?.classId ? classNames.get(p.classId) ?? '' : '',
          learnerStatus: p?.status ?? '',
        };
      })
      .sort((a, b) => a.name.localeCompare(b.name));
  }

  async listMembers(actor: Actor, teamId: string) {
    requirePermission(actor, Perm.sports.view);
    await this.findTeam(actor.schoolId, teamId);
    return this.roster(actor.schoolId, teamId);
  }

  async addMember(actor: Actor, teamId: string, dto: AddMemberDto) {
    requirePermission(actor, Perm.sports.edit);
    await this.findTeam(actor.schoolId, teamId);
    const pupil = await this.learners.findOne({ where: { id: dto.learnerId, schoolId: actor.schoolId } });
    if (!pupil) throw new NotFoundException('Learner not found');
    if (pupil.status !== 'active') throw new ConflictException('Only active learners can join a team');
    try {
      return await this.members.manager.transaction(async (m) => {
        const row = await m.getRepository(SportsMember).save(
          m.getRepository(SportsMember).create({ schoolId: actor.schoolId, teamId, learnerId: dto.learnerId, position: dto.position?.trim() || null }),
        );
        await this.audit.record(actor, { action: 'create', table: 'sports_members', recordId: row.id, newValue: { teamId, learnerId: dto.learnerId, position: row.position } }, m);
        return row;
      });
    } catch (e) {
      if (isUnique(e)) throw new ConflictException('This learner is already in the team');
      throw e;
    }
  }

  async removeMember(actor: Actor, teamId: string, learnerId: string) {
    requirePermission(actor, Perm.sports.edit);
    await this.findTeam(actor.schoolId, teamId);
    const link = await this.members.findOne({ where: { schoolId: actor.schoolId, teamId, learnerId } });
    if (!link) throw new NotFoundException('That learner is not in this team');
    return this.members.manager.transaction(async (m) => {
      await m.getRepository(SportsMember).delete({ id: link.id, schoolId: actor.schoolId });
      await this.audit.record(actor, { action: 'delete', table: 'sports_members', recordId: link.id, oldValue: { teamId, learnerId, position: link.position } }, m);
      return { removed: true };
    });
  }

  // ---- Fixtures --------------------------------------------------------

  async listFixtures(actor: Actor, teamId?: string) {
    requirePermission(actor, Perm.sports.view);
    const rows = await this.fixtures.find({
      where: teamId ? { schoolId: actor.schoolId, teamId } : { schoolId: actor.schoolId },
      order: { fixtureOn: 'DESC' },
      take: 300,
    });
    const names = new Map((await this.teams.find({ where: { schoolId: actor.schoolId } })).map((t) => [t.id, t.name]));
    return rows.map((f) => ({ ...f, teamName: names.get(f.teamId) ?? '' }));
  }

  async createFixture(actor: Actor, teamId: string, dto: CreateFixtureDto) {
    requirePermission(actor, Perm.sports.edit);
    await this.findTeam(actor.schoolId, teamId);
    return this.fixtures.manager.transaction(async (m) => {
      const row = await m.getRepository(SportsFixture).save(
        m.getRepository(SportsFixture).create({
          schoolId: actor.schoolId,
          teamId,
          opponent: dto.opponent.trim(),
          venue: dto.venue?.trim() || null,
          fixtureOn: dto.fixtureOn,
          status: 'planned',
          ourScore: null,
          theirScore: null,
        }),
      );
      await this.audit.record(actor, { action: 'create', table: 'sports_fixtures', recordId: row.id, newValue: { teamId, opponent: row.opponent, fixtureOn: row.fixtureOn } }, m);
      return row;
    });
  }

  // A fixture is marked played only with both scores. Scores can be corrected afterwards, and each change is logged.
  async updateFixture(actor: Actor, id: string, dto: UpdateFixtureDto) {
    requirePermission(actor, Perm.sports.edit);
    return this.fixtures.manager.transaction(async (m) => {
      const f = await m.getRepository(SportsFixture).findOne({ where: { id, schoolId: actor.schoolId }, lock: { mode: 'pessimistic_write' } });
      if (!f) throw new NotFoundException('Fixture not found');
      const status = dto.status ?? f.status;
      const ourScore = dto.ourScore ?? f.ourScore;
      const theirScore = dto.theirScore ?? f.theirScore;
      if (status === 'played' && (ourScore === null || theirScore === null)) {
        throw new BadRequestException('Enter both scores to mark a fixture as played');
      }
      const before = { status: f.status, opponent: f.opponent, venue: f.venue, fixtureOn: f.fixtureOn, ourScore: f.ourScore, theirScore: f.theirScore };
      f.status = status;
      f.ourScore = status === 'cancelled' ? null : ourScore;
      f.theirScore = status === 'cancelled' ? null : theirScore;
      if (dto.opponent != null) f.opponent = dto.opponent.trim();
      if (dto.venue != null) f.venue = dto.venue.trim() || null;
      if (dto.fixtureOn != null) f.fixtureOn = dto.fixtureOn;
      const saved = await m.getRepository(SportsFixture).save(f);
      await this.audit.record(actor, { action: 'update', table: 'sports_fixtures', recordId: id, oldValue: before, newValue: { status: saved.status, opponent: saved.opponent, venue: saved.venue, fixtureOn: saved.fixtureOn, ourScore: saved.ourScore, theirScore: saved.theirScore } }, m);
      return saved;
    });
  }

  async fixturesCsv(actor: Actor): Promise<string> {
    requirePermission(actor, Perm.sports.save);
    const rows = await this.listFixtures(actor);
    const header = ['team', 'fixture_on', 'opponent', 'venue', 'status', 'our_score', 'their_score'];
    const lines = rows.map((f) => [f.teamName, f.fixtureOn, f.opponent, f.venue ?? '', f.status, f.ourScore ?? '', f.theirScore ?? ''].map(csvCell).join(','));
    await this.audit.record(actor, { action: 'generate', table: 'sports_fixtures', newValue: { export: 'csv', rows: rows.length } });
    return [header.join(','), ...lines].join('\n') + '\n';
  }

  // ---- Messages, PDF, share --------------------------------------------

  // Texts the guardians of active members. Siblings share a phone, so each number is texted once.
  async messageTeam(actor: Actor, teamId: string, dto: MessageTeamDto) {
    requirePermission(actor, Perm.sports.message);
    const team = await this.findTeam(actor.schoolId, teamId);
    const links = await this.members.find({ where: { schoolId: actor.schoolId, teamId } });
    const pupils = links.length ? await this.learners.find({ where: { schoolId: actor.schoolId, id: In(links.map((l) => l.learnerId)), status: 'active' } }) : [];
    if (pupils.length === 0) throw new BadRequestException('No active members in this team');
    const rows = await this.guardians.find({ where: { schoolId: actor.schoolId, learnerId: In(pupils.map((p) => p.id)), receivesSms: true } });
    const sent = new Set<string>();
    let queued = 0;
    let badPhone = 0;
    for (const g of rows) {
      if (!g.phone || sent.has(g.phone)) continue;
      sent.add(g.phone);
      try {
        await this.messaging.queue(actor.schoolId, { to: g.phone, body: dto.body.trim(), learnerId: g.learnerId, guardianId: g.id, createdByUserId: actor.userId });
        queued += 1;
      } catch (e) {
        if (e instanceof BadRequestException) badPhone += 1;
        else throw e;
      }
    }
    await this.audit.record(actor, { action: 'send', table: 'sports_teams', recordId: teamId, newValue: { team: team.name, recipients: queued, badPhone, length: dto.body.trim().length } });
    const parts = [`Queued ${queued} text${queued === 1 ? '' : 's'} to guardians in ${team.name}.`];
    if (badPhone) parts.push(`${badPhone} number${badPhone === 1 ? ' is' : 's are'} not valid.`);
    return { queued, message: parts.join(' ') };
  }

  async rosterPdf(actor: Actor, teamId: string): Promise<Buffer> {
    requirePermission(actor, Perm.sports.print);
    const team = await this.findTeam(actor.schoolId, teamId);
    const school = await this.school.getSchool(actor.schoolId);
    const members = await this.roster(actor.schoolId, teamId);
    const fixtures = await this.fixtures.find({ where: { schoolId: actor.schoolId, teamId }, order: { fixtureOn: 'ASC' } });
    await this.audit.record(actor, { action: 'generate', table: 'sports_teams', recordId: teamId, newValue: { report: 'roster', members: members.length, fixtures: fixtures.length } });
    return renderPdf((doc) => {
      pdfHeading(doc, school.name, `${team.name} · ${team.sport}`, `Coach: ${team.coach ?? '—'} · ${members.length} members · printed ${todayIso()}`);
      pdfTable(
        doc,
        [
          { label: 'Name', width: 180 },
          { label: 'Admission no.', width: 110 },
          { label: 'Class', width: 110 },
          { label: 'Position', width: 95 },
        ],
        members.map((m) => [m.name, m.admissionNo, m.className || '—', m.position ?? '—']),
      );
      doc.moveDown(0.8);
      doc.font('Helvetica-Bold').fontSize(10).text('Fixtures');
      pdfTable(
        doc,
        [
          { label: 'Date', width: 90 },
          { label: 'Opponent', width: 160 },
          { label: 'Venue', width: 110 },
          { label: 'Status', width: 60 },
          { label: 'Score', width: 75, align: 'right' },
        ],
        fixtures.map((f) => [f.fixtureOn, f.opponent, f.venue ?? '—', f.status, scoreText(f)]),
      );
    });
  }

  // Same meaning as the messaging share: the note goes to the chosen roles' inbox.
  async shareTeam(actor: Actor, teamId: string, dto: ShareRecordDto) {
    requirePermission(actor, Perm.sports.share);
    const team = await this.findTeam(actor.schoolId, teamId);
    const count = await this.members.count({ where: { schoolId: actor.schoolId, teamId } });
    const upcoming = await this.fixtures.find({ where: { schoolId: actor.schoolId, teamId, status: 'planned' }, order: { fixtureOn: 'ASC' }, take: 5 });
    const lines = [`${team.name} · ${team.sport} · Coach ${team.coach ?? '—'}`, `${count} member${count === 1 ? '' : 's'}`];
    for (const f of upcoming) lines.push(`${f.fixtureOn}: vs ${f.opponent}${f.venue ? ` at ${f.venue}` : ''}`);
    if (upcoming.length === 0) lines.push('No fixtures planned.');
    return this.messaging.share(actor, { page: 'sports', recordId: teamId, toRoles: dto.toRoles, title: dto.title, body: lines.join('\n').slice(0, 2000) });
  }
}
