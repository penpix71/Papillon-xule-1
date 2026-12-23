import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { createHmac, timingSafeEqual } from 'crypto';
import archiver from 'archiver';
import * as QRCode from 'qrcode';
import { In, MoreThan, Repository } from 'typeorm';
import { AuditService } from '../../common/audit/audit.service';
import { Actor } from '../../common/decorators';
import { Perm } from '../../common/permissions';
import { config } from '../../config';
import { AcademicYear, LearningArea, School, SchoolClass, Term } from '../school/school.entities';
import { SchoolService } from '../school/school.service';
import { Learner } from '../learners/learner.entities';
import { Invoice } from '../fees/fee.entities';
import { RoleAssignment, User } from '../users/user.entities';
import { MarkDelegation, ReportComment, ReportMark, ReportStage, SubjectAssignment } from './termreports.entities';
import { ClassTermQueryDto, CommentDto, DecisionDto, PrintDto, ReportQueryDto, RequestDelegationDto, SaveMarksDto, SetAssignmentDto, StageDto, SubjectQueryDto, TermQueryDto } from './dto';
import {
  balanceText,
  checkMarkValue,
  computeClass,
  computeSubject,
  DEFAULT_MOTTO,
  aoiText,
  DEFAULT_REPORT_GRADES,
  editableFields,
  fmt,
  GradeBand,
  initialsOf,
  levelLabel,
  LearnerInput,
  LearnerResult,
  longDate,
  markText,
  MarkField,
  missingCount,
  RawMarks,
  reportFileName,
  reportIdOf,
  reportTitle,
  ReportType,
  romanOrdinal,
  SubjectInput,
  zipFileName,
  EMPTY_MARKS,
  ClassResult,
  gradeKeyRows,
  Paper,
  PAPERS,
  paperInitials,
  paperOfField,
  pendingByPaper,
  ReportStage as StageName,
} from './termreports.calc';
import { renderReportPdf, ReportPageData, ReportSubjectLine } from './termreports.pdf';

const MARK_FIELDS: MarkField[] = ['aoi1_p1', 'aoi2_p1', 'aoi3_p1', 'aoi1_p2', 'aoi2_p2', 'aoi3_p2', 'mot1', 'mot2', 'eot1', 'eot2'];
const APPROVAL_DAYS = 7;
const DAY_MS = 24 * 60 * 60 * 1000;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type Authority = { via: 'teacher' } | { via: 'delegate'; delegation: MarkDelegation };

// What one person may do on one subject: the papers they may write, and the papers whose MOT an unlock has reopened.
interface Access {
  papers: Map<Paper, Authority>;
  unlocked: Set<Paper>;
}

// The verify token is the report id (MOT|termId|learnerId), base64url, then an HMAC of it. The public endpoint reads
// the id back from the token and checks the HMAC before it looks anything up.
export function makeVerifyToken(report: ReportType, termId: string, learnerId: string): string {
  const id = reportIdOf(report, termId, learnerId);
  const body = Buffer.from(id, 'utf8').toString('base64url');
  return `${body}.${signId(id)}`;
}

function signId(id: string): string {
  return createHmac('sha256', config.jwtSecret).update(`term-report:${id}`).digest('base64url');
}

export function readVerifyToken(token: string): { report: ReportType; termId: string; learnerId: string } | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const id = Buffer.from(parts[0], 'base64url').toString('utf8');
  const expected = signId(id);
  const given = Buffer.from(parts[1], 'utf8');
  const want = Buffer.from(expected, 'utf8');
  if (given.length !== want.length || !timingSafeEqual(given, want)) return null;
  const [report, termId, learnerId] = id.split('|');
  if ((report !== 'MOT' && report !== 'EOT') || !UUID.test(termId ?? '') || !UUID.test(learnerId ?? '')) return null;
  return { report, termId, learnerId };
}

function learnerName(l: Pick<Learner, 'firstName' | 'lastName' | 'otherNames'>): string {
  return [l.lastName, l.firstName, l.otherNames].filter(Boolean).join(' ');
}

// Blank for a value that is not there yet; the totals box says Pending instead.
function orBlank(x: number | null | undefined, dp: number): string {
  return x === null || x === undefined ? '' : fmt(x, dp);
}

// The AOI marks of one paper, AOI 1 first. AOI 3 is on the EOT report only. "Pending" until each one is entered.
function aoiCells(m: RawMarks, paper: 1 | 2, report: ReportType): string[] {
  const values = paper === 1 ? [m.aoi1_p1, m.aoi2_p1, m.aoi3_p1] : [m.aoi1_p2, m.aoi2_p2, m.aoi3_p2];
  return (report === 'EOT' ? values : values.slice(0, 2)).map((x) => aoiText(x));
}

function snapshot(m: Partial<RawMarks> | null | undefined): RawMarks | null {
  if (!m) return null;
  return {
    aoi1_p1: m.aoi1_p1 ?? null,
    aoi2_p1: m.aoi2_p1 ?? null,
    aoi3_p1: m.aoi3_p1 ?? null,
    aoi1_p2: m.aoi1_p2 ?? null,
    aoi2_p2: m.aoi2_p2 ?? null,
    aoi3_p2: m.aoi3_p2 ?? null,
    mot1: m.mot1 ?? null,
    mot2: m.mot2 ?? null,
    eot1: m.eot1 ?? null,
    eot2: m.eot2 ?? null,
  };
}

function zipBuffers(entries: { name: string; data: Buffer }[]): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const archive = archiver('zip', { zlib: { level: 9 } });
    const chunks: Buffer[] = [];
    archive.on('data', (c: Buffer) => chunks.push(c));
    archive.on('end', () => resolve(Buffer.concat(chunks)));
    archive.on('error', reject);
    for (const e of entries) archive.append(e.data, { name: e.name });
    archive.finalize().catch(reject);
  });
}

// Shared data for one request: the term, the year, the school settings and the next term.
interface TermContext {
  schoolId: string;
  term: Term;
  yearNo: number; // the academic year's name when it is a year, else the year the term starts
  school: { name: string; addressLine: string; motto: string; gradeKey: GradeBand[] };
  nextTermLine: string;
  headName: string;
}

interface ClassContext {
  cls: SchoolClass;
  stage: string;
  subjects: SubjectInput[];
  learners: Learner[];
  result: ClassResult;
  comments: Map<string, ReportComment>;
  balances: Map<string, number>;
  classTeacherName: string;
  marksByLearner: Map<string, Record<string, RawMarks>>;
}

@Injectable()
export class TermReportsService {
  constructor(
    @InjectRepository(SubjectAssignment) private readonly assignments: Repository<SubjectAssignment>,
    @InjectRepository(ReportMark) private readonly marks: Repository<ReportMark>,
    @InjectRepository(MarkDelegation) private readonly delegations: Repository<MarkDelegation>,
    @InjectRepository(ReportStage) private readonly stages: Repository<ReportStage>,
    @InjectRepository(ReportComment) private readonly comments: Repository<ReportComment>,
    @InjectRepository(SchoolClass) private readonly classes: Repository<SchoolClass>,
    @InjectRepository(LearningArea) private readonly areas: Repository<LearningArea>,
    @InjectRepository(Term) private readonly terms: Repository<Term>,
    @InjectRepository(AcademicYear) private readonly years: Repository<AcademicYear>,
    @InjectRepository(School) private readonly schools: Repository<School>,
    @InjectRepository(Learner) private readonly learners: Repository<Learner>,
    @InjectRepository(Invoice) private readonly invoices: Repository<Invoice>,
    @InjectRepository(User) private readonly users: Repository<User>,
    @InjectRepository(RoleAssignment) private readonly roles: Repository<RoleAssignment>,
    private readonly school: SchoolService,
    private readonly audit: AuditService,
  ) {}

  // ---------- lookups

  private async classOf(schoolId: string, id: string): Promise<SchoolClass> {
    const row = await this.classes.findOne({ where: { id, schoolId } });
    if (!row) throw new NotFoundException('Class not found');
    return row;
  }

  private async areaOf(schoolId: string, id: string): Promise<LearningArea> {
    const row = await this.areas.findOne({ where: { id, schoolId } });
    if (!row) throw new NotFoundException('Subject not found');
    return row;
  }

  private async termOf(schoolId: string, id: string): Promise<Term> {
    const row = await this.terms.findOne({ where: { id, schoolId } });
    if (!row) throw new NotFoundException('Term not found');
    return row;
  }

  private async usersById(schoolId: string, ids: (string | null | undefined)[]): Promise<Map<string, User>> {
    const clean = [...new Set(ids.filter((x): x is string => !!x))];
    if (clean.length === 0) return new Map();
    const rows = await this.users.find({ where: { schoolId, id: In(clean) } });
    return new Map(rows.map((u) => [u.id, u]));
  }

  private async assignmentsFor(schoolId: string, classId: string, learningAreaId: string): Promise<SubjectAssignment[]> {
    return this.assignments.find({ where: { schoolId, classId, learningAreaId } });
  }

  private async stageOf(schoolId: string, classId: string, termId: string): Promise<string> {
    const row = await this.stages.findOne({ where: { schoolId, classId, termId } });
    return row?.stage ?? 'mot';
  }

  private async activeLearnersOf(schoolId: string, classId: string): Promise<Learner[]> {
    return this.learners.find({ where: { schoolId, classId, status: 'active' }, order: { lastName: 'ASC', firstName: 'ASC' } });
  }

  // An approved delegation for one paper that names one of its teachers. requestedBy limits it to the DOS who asked.
  private async activeDelegation(
    schoolId: string,
    kind: 'entry' | 'unlock_mot',
    classId: string,
    learningAreaId: string,
    termId: string,
    paper: Paper,
    teacherIds: string[],
    requestedBy?: string,
  ): Promise<MarkDelegation | null> {
    if (teacherIds.length === 0) return null;
    const rows = await this.delegations.find({
      where: {
        schoolId,
        kind,
        status: 'approved',
        classId,
        learningAreaId,
        termId,
        paper,
        teacherUserId: In(teacherIds),
        ...(requestedBy ? { requestedByUserId: requestedBy } : {}),
      },
      order: { approvedAt: 'DESC' },
    });
    const now = Date.now();
    return rows.find((r) => r.expiresAt && r.expiresAt.getTime() > now) ?? null;
  }

  // What the actor may write, paper by paper. A teacher on a paper writes it (with marks.edit). The DOS writes it only
  // with an approved entry delegation for that paper. An approved unlock_mot reopens that paper's MOT mark.
  private async accessFor(actor: Actor, classId: string, learningAreaId: string, termId: string, assignments: SubjectAssignment[]): Promise<Access> {
    const papers = new Map<Paper, Authority>();
    const unlocked = new Set<Paper>();
    for (const p of PAPERS) {
      const teacherIds = assignments.filter((a) => a.paper === p).map((a) => a.teacherUserId);
      if (teacherIds.length === 0) continue;
      if (teacherIds.includes(actor.userId) && actor.permissions.includes(Perm.marks.edit)) {
        papers.set(p, { via: 'teacher' });
      } else if (actor.permissions.includes(Perm.marks.delegate)) {
        const d = await this.activeDelegation(actor.schoolId, 'entry', classId, learningAreaId, termId, p, teacherIds, actor.userId);
        if (d) papers.set(p, { via: 'delegate', delegation: d });
      }
      if (await this.activeDelegation(actor.schoolId, 'unlock_mot', classId, learningAreaId, termId, p, teacherIds)) unlocked.add(p);
    }
    return { papers, unlocked };
  }

  // The authority that covers one field: the authority for its paper. Every AOI and mark belongs to one paper, so a
  // teacher of paper 1 has no authority over paper 2's AOIs, and the other way round.
  private authorityOf(access: Access, f: MarkField): Authority | null {
    return access.papers.get(paperOfField(f)) ?? null;
  }

  private refusal(names: string): string {
    return `Only ${names} can enter these marks. The DOS can enter them only after the head teacher approves a request.`;
  }

  // "Joan Nakato / Peter Okello": the teachers of one paper, or of the whole subject when no paper is given.
  private async teacherNames(schoolId: string, assignments: SubjectAssignment[], paper?: Paper): Promise<string> {
    const rows = paper ? assignments.filter((a) => a.paper === paper) : assignments;
    const names = await this.usersById(schoolId, rows.map((a) => a.teacherUserId));
    const list = [...new Set(rows.map((a) => this.nameOf(names, a.teacherUserId)).filter((n): n is string => !!n))];
    return list.length ? list.join(' / ') : 'the subject teacher';
  }

  private lockedReason(stage: string, field: MarkField): string {
    if (stage === 'closed') return 'The EOT stage is closed for this class, so its marks are read only.';
    if (field.startsWith('aoi3') || field.startsWith('eot')) return 'EOT AOI 3 and EOT marks open when the DOS opens the EOT stage.';
    return 'The MOT AOIs and marks are read only once the EOT stage is open. The DOS can request an unlock for that paper from the head teacher.';
  }

  private nameOf(map: Map<string, User>, id: string | null | undefined): string | null {
    if (!id) return null;
    return map.get(id)?.fullName ?? null;
  }

  // ---------- subject teachers

  async listAssignments(actor: Actor, classId?: string) {
    const rows = await this.assignments.find({ where: classId ? { schoolId: actor.schoolId, classId } : { schoolId: actor.schoolId } });
    const [classRows, areaRows, userRows] = await Promise.all([
      this.classes.find({ where: { schoolId: actor.schoolId } }),
      this.areas.find({ where: { schoolId: actor.schoolId } }),
      this.usersById(actor.schoolId, rows.map((r) => r.teacherUserId)),
    ]);
    const classById = new Map(classRows.map((c) => [c.id, c]));
    const areaById = new Map(areaRows.map((a) => [a.id, a]));
    return rows
      .map((r) => ({
        id: r.id,
        classId: r.classId,
        className: classById.get(r.classId)?.name ?? '',
        learningAreaId: r.learningAreaId,
        subject: areaById.get(r.learningAreaId)?.name ?? '',
        paper: r.paper,
        teacherUserId: r.teacherUserId,
        teacherName: this.nameOf(userRows, r.teacherUserId) ?? '',
        teacherInitials: initialsOf(this.nameOf(userRows, r.teacherUserId)),
      }))
      .sort((a, b) => a.className.localeCompare(b.className) || a.subject.localeCompare(b.subject) || a.paper - b.paper || a.teacherName.localeCompare(b.teacherName));
  }

  // Staff who can be a subject teacher. Active accounts only.
  async listTeachers(schoolId: string) {
    const rows = await this.users.find({ where: { schoolId, status: 'active' }, order: { fullName: 'ASC' } });
    return rows.map((u) => ({ id: u.id, fullName: u.fullName }));
  }

  // Sets the whole list of teachers for one paper of a subject in a class. Teachers left out are removed, new ones are
  // added. Marks already entered stay as they are. An empty list clears that paper.
  async setAssignment(actor: Actor, dto: SetAssignmentDto) {
    const cls = await this.classOf(actor.schoolId, dto.classId);
    const area = await this.areaOf(actor.schoolId, dto.learningAreaId);
    const wanted = [...new Set(dto.teacherUserIds)];
    const teachers = wanted.length ? await this.users.find({ where: { id: In(wanted), schoolId: actor.schoolId } }) : [];
    if (teachers.length !== wanted.length) throw new BadRequestException('One of those teachers is not in this school');
    const inactive = teachers.find((t) => t.status !== 'active');
    if (inactive) throw new BadRequestException(`${inactive.fullName} does not have an active account`);
    const current = await this.assignments.find({ where: { schoolId: actor.schoolId, classId: cls.id, learningAreaId: area.id, paper: dto.paper } });
    const keep = new Set(wanted);
    const have = new Set(current.map((r) => r.teacherUserId));
    const removed = current.filter((r) => !keep.has(r.teacherUserId));
    const added = wanted.filter((id) => !have.has(id));
    await this.assignments.manager.transaction(async (m) => {
      const repo = m.getRepository(SubjectAssignment);
      for (const r of removed) {
        await this.audit.record(actor, { action: 'other', table: 'subject_assignments', recordId: r.id, oldValue: { paper: r.paper, teacherUserId: r.teacherUserId }, newValue: { removed: true } }, m);
      }
      if (removed.length) await repo.remove(removed);
      for (const id of added) {
        const row = await repo.save(repo.create({ schoolId: actor.schoolId, classId: cls.id, learningAreaId: area.id, paper: dto.paper, teacherUserId: id, assignedByUserId: actor.userId }));
        await this.audit.record(actor, { action: 'create', table: 'subject_assignments', recordId: row.id, newValue: { classId: cls.id, learningAreaId: area.id, paper: dto.paper, teacherUserId: id } }, m);
      }
    });
    const names = await this.usersById(actor.schoolId, wanted);
    return {
      classId: cls.id,
      className: cls.name,
      learningAreaId: area.id,
      subject: area.name,
      paper: dto.paper,
      teachers: wanted.map((id) => ({ userId: id, name: this.nameOf(names, id) ?? '' })),
    };
  }

  // ---------- the grid for one subject

  async grid(actor: Actor, q: SubjectQueryDto) {
    const cls = await this.classOf(actor.schoolId, q.classId);
    const area = await this.areaOf(actor.schoolId, q.learningAreaId);
    const term = await this.termOf(actor.schoolId, q.termId);
    const assignments = await this.assignmentsFor(actor.schoolId, cls.id, area.id);
    const stage = await this.stageOf(actor.schoolId, cls.id, term.id);
    const learners = await this.activeLearnersOf(actor.schoolId, cls.id);
    const markRows = await this.marks.find({ where: { schoolId: actor.schoolId, classId: cls.id, learningAreaId: area.id, termId: term.id } });
    const byLearner = new Map(markRows.map((m) => [m.learnerId, m]));
    const access = await this.accessFor(actor, cls.id, area.id, term.id, assignments);
    const names = await this.usersById(actor.schoolId, [
      ...markRows.flatMap((m) => [m.enteredByUserId, m.onBehalfOfUserId, m.approvedByUserId]),
      ...assignments.map((a) => a.teacherUserId),
    ]);
    const reqStage: ReportType = stage === 'mot' ? 'MOT' : 'EOT';
    const rows = learners.map((l) => {
      const m = byLearner.get(l.id) ?? null;
      return {
        learnerId: l.id,
        admissionNo: l.admissionNo,
        name: learnerName(l),
        sex: l.gender === 'female' ? 'F' : 'M',
        marks: snapshot(m) ?? { ...EMPTY_MARKS },
        missing: missingCount(reqStage, m),
        enteredBy: this.nameOf(names, m?.enteredByUserId),
        onBehalfOf: this.nameOf(names, m?.onBehalfOfUserId),
        approvedBy: this.nameOf(names, m?.approvedByUserId),
        approvedAt: m?.approvedAt ?? null,
        enteredAt: m?.enteredAt ?? null,
      };
    });
    const termClosed = term.isClosed;
    // Each paper's teachers, and whether this person may enter that paper. The screen shows both papers: the other
    // paper's values are read only for this person, and `editable` lists exactly the cells they may change.
    const papers = PAPERS.map((p) => {
      const teachers = assignments
        .filter((a) => a.paper === p)
        .map((a) => ({ userId: a.teacherUserId, name: this.nameOf(names, a.teacherUserId) ?? '', initials: initialsOf(this.nameOf(names, a.teacherUserId)) }));
      return {
        paper: p,
        teachers,
        initials: paperInitials(teachers.map((t) => t.name)),
        mayEnter: access.papers.has(p),
        unlocked: access.unlocked.has(p),
      };
    });
    let reason: string | null = null;
    if (assignments.length === 0) reason = 'No subject teacher is assigned to this subject yet.';
    else if (termClosed) reason = `${term.name} is closed.`;
    else if (access.papers.size === 0) reason = this.refusal(await this.teacherNames(actor.schoolId, assignments));
    return {
      classId: cls.id,
      className: cls.name,
      learningAreaId: area.id,
      subject: area.name,
      termId: term.id,
      termName: term.name,
      termOrdinal: term.ordinal,
      stage,
      termClosed,
      papers,
      canEnter: access.papers.size > 0 && !termClosed,
      canEnterReason: reason,
      editable: termClosed || access.papers.size === 0 ? [] : editableFields(stage as StageName, new Set(access.papers.keys()), access.unlocked),
      pending: rows.reduce((a, r) => a + r.missing, 0),
      rows,
    };
  }

  // ---------- writing marks

  // Each changed AOI and mark is checked against its paper: only the teachers of that paper (or a DOS with an approved
  // delegation for it) may change it, and an unlock is per paper. A cell whose value does not change is not checked,
  // so a grid can send whole rows.
  async saveMarks(actor: Actor, dto: SaveMarksDto) {
    const cls = await this.classOf(actor.schoolId, dto.classId);
    const area = await this.areaOf(actor.schoolId, dto.learningAreaId);
    const term = await this.termOf(actor.schoolId, dto.termId);
    await this.school.assertTermOpen(actor.schoolId, term.id);
    const assignments = await this.assignmentsFor(actor.schoolId, cls.id, area.id);
    if (assignments.length === 0) throw new BadRequestException('This subject has no subject teacher yet. Assign one first.');
    const access = await this.accessFor(actor, cls.id, area.id, term.id, assignments);
    if (access.papers.size === 0) throw new ForbiddenException(this.refusal(await this.teacherNames(actor.schoolId, assignments)));

    const stage = await this.stageOf(actor.schoolId, cls.id, term.id);
    const editable = editableFields(stage as StageName, new Set(access.papers.keys()), access.unlocked);
    const learners = await this.activeLearnersOf(actor.schoolId, cls.id);
    const byId = new Map(learners.map((l) => [l.id, l]));
    const existing = await this.marks.find({
      where: { schoolId: actor.schoolId, classId: cls.id, learningAreaId: area.id, termId: term.id, learnerId: In(dto.rows.map((r) => r.learnerId)) },
    });
    const priorBy = new Map(existing.map((m) => [m.learnerId, m]));

    // Checks every value first, so a bad row changes nothing.
    const problems: string[] = [];
    const notAssigned = new Set<Paper>();
    let lockedMessage: string | null = null;
    for (const row of dto.rows) {
      const l = byId.get(row.learnerId);
      if (!l) throw new BadRequestException(`A learner in this list is not an active learner in ${cls.name}.`);
      const prior = priorBy.get(l.id) ?? null;
      for (const f of MARK_FIELDS) {
        const v = row[f];
        if (v === undefined) continue;
        const msg = checkMarkValue(f, v);
        if (msg) {
          problems.push(`${learnerName(l)}: ${msg}`);
          continue;
        }
        if ((prior?.[f] ?? null) === (v ?? null)) continue;
        const p = paperOfField(f);
        if (!access.papers.has(p)) notAssigned.add(p);
        else if (!editable.includes(f)) lockedMessage = lockedMessage ?? this.lockedReason(stage, f);
      }
    }
    if (problems.length) throw new BadRequestException(problems);
    if (notAssigned.size) {
      const lines = await Promise.all(
        [...notAssigned].sort().map(async (p) => `You are not assigned to paper ${p} of this subject. Paper ${p} is taught by ${await this.teacherNames(actor.schoolId, assignments, p)}.`),
      );
      throw new ForbiddenException(lines);
    }
    if (lockedMessage) throw new ConflictException(lockedMessage);

    const now = new Date();
    const written = await this.marks.manager.transaction(async (m) => {
      let count = 0;
      for (const row of dto.rows) {
        const l = byId.get(row.learnerId) as Learner;
        const prior = priorBy.get(l.id) ?? null;
        const mark = prior ?? m.getRepository(ReportMark).create({
          ...EMPTY_MARKS,
          schoolId: actor.schoolId,
          learnerId: l.id,
          classId: cls.id,
          learningAreaId: area.id,
          termId: term.id,
        });
        const before = snapshot(prior);
        let changed = false;
        let viaDelegate: MarkDelegation | null = null;
        for (const f of MARK_FIELDS) {
          const v = row[f];
          if (v === undefined) continue;
          const next = v ?? null;
          if (mark[f] === next) continue;
          mark[f] = next;
          changed = true;
          const auth = this.authorityOf(access, f);
          if (auth?.via === 'delegate') viaDelegate = viaDelegate ?? auth.delegation;
        }
        if (!changed) continue;
        mark.enteredByUserId = actor.userId;
        mark.enteredAt = now;
        if (viaDelegate) {
          mark.onBehalfOfUserId = viaDelegate.teacherUserId;
          mark.approvedByUserId = viaDelegate.approvedByUserId;
          mark.approvedAt = viaDelegate.approvedAt;
        } else {
          mark.onBehalfOfUserId = null;
          mark.approvedByUserId = null;
          mark.approvedAt = null;
        }
        const saved = await m.getRepository(ReportMark).save(mark);
        await this.audit.record(
          actor,
          {
            action: prior ? 'update' : 'create',
            table: 'report_marks',
            recordId: saved.id,
            oldValue: before,
            newValue: { ...snapshot(saved), learnerId: l.id, classId: cls.id, learningAreaId: area.id, termId: term.id, onBehalfOfUserId: saved.onBehalfOfUserId, approvedByUserId: saved.approvedByUserId },
          },
          m,
        );
        count++;
      }
      return count;
    });
    return { saved: written };
  }

  // ---------- delegations

  private delegationView(row: MarkDelegation, names: Map<string, User>, areaName: string, className: string) {
    return {
      id: row.id,
      kind: row.kind,
      status: row.status,
      classId: row.classId,
      className,
      learningAreaId: row.learningAreaId,
      subject: areaName,
      termId: row.termId,
      paper: row.paper,
      teacherUserId: row.teacherUserId,
      teacherName: this.nameOf(names, row.teacherUserId) ?? '',
      requestedByUserId: row.requestedByUserId,
      requestedByName: this.nameOf(names, row.requestedByUserId) ?? '',
      reason: row.reason,
      approvedByName: this.nameOf(names, row.approvedByUserId),
      approvedAt: row.approvedAt,
      expiresAt: row.expiresAt,
      active: row.status === 'approved' && !!row.expiresAt && row.expiresAt.getTime() > Date.now(),
      decidedByName: this.nameOf(names, row.decidedByUserId),
      decidedAt: row.decidedAt,
      decisionNote: row.decisionNote,
      createdAt: row.createdAt,
    };
  }

  // The head teacher sees every request. Anyone else sees only the requests they made.
  async listDelegations(actor: Actor) {
    const canDecide = actor.permissions.includes(Perm.marks.approve);
    const rows = await this.delegations.find({
      where: canDecide ? { schoolId: actor.schoolId } : { schoolId: actor.schoolId, requestedByUserId: actor.userId },
      order: { createdAt: 'DESC' },
      take: 200,
    });
    const [classRows, areaRows] = await Promise.all([
      this.classes.find({ where: { schoolId: actor.schoolId } }),
      this.areas.find({ where: { schoolId: actor.schoolId } }),
    ]);
    const classById = new Map(classRows.map((c) => [c.id, c.name]));
    const areaById = new Map(areaRows.map((a) => [a.id, a.name]));
    const names = await this.usersById(actor.schoolId, rows.flatMap((r) => [r.teacherUserId, r.requestedByUserId, r.approvedByUserId, r.decidedByUserId]));
    return rows.map((r) => this.delegationView(r, names, areaById.get(r.learningAreaId) ?? '', classById.get(r.classId) ?? ''));
  }

  async requestEntry(actor: Actor, dto: RequestDelegationDto) {
    return this.createRequest(actor, dto, 'entry');
  }

  // Asks to change MOT marks after EOT has opened. Allowed once the stage is eot or closed.
  async requestUnlock(actor: Actor, dto: RequestDelegationDto) {
    const stage = await this.stageOf(actor.schoolId, dto.classId, dto.termId);
    if (stage === 'mot') throw new ConflictException('MOT marks can still change, so no unlock is needed until the EOT stage opens.');
    return this.createRequest(actor, dto, 'unlock_mot');
  }

  private async createRequest(actor: Actor, dto: RequestDelegationDto, kind: 'entry' | 'unlock_mot') {
    const cls = await this.classOf(actor.schoolId, dto.classId);
    const area = await this.areaOf(actor.schoolId, dto.learningAreaId);
    const term = await this.termOf(actor.schoolId, dto.termId);
    const assignments = await this.assignmentsFor(actor.schoolId, cls.id, area.id);
    const onPaper = assignments.filter((a) => a.paper === dto.paper);
    if (onPaper.length === 0) throw new BadRequestException(`Paper ${dto.paper} of this subject has no teacher yet. Assign one first.`);
    if (!onPaper.some((a) => a.teacherUserId === dto.teacherUserId)) throw new BadRequestException(`That teacher does not teach paper ${dto.paper} of this subject.`);
    const waiting = await this.delegations.findOne({
      where: { schoolId: actor.schoolId, kind, status: 'pending', classId: cls.id, learningAreaId: area.id, termId: term.id, paper: dto.paper, teacherUserId: dto.teacherUserId },
    });
    if (waiting) throw new ConflictException('A request for this teacher and paper is already waiting for the head teacher.');
    const row = await this.delegations.save(
      this.delegations.create({
        schoolId: actor.schoolId,
        kind,
        status: 'pending',
        classId: cls.id,
        learningAreaId: area.id,
        termId: term.id,
        paper: dto.paper,
        teacherUserId: dto.teacherUserId,
        requestedByUserId: actor.userId,
        reason: dto.reason.trim(),
      }),
    );
    await this.audit.record(actor, {
      action: 'create',
      table: 'mark_delegations',
      recordId: row.id,
      newValue: { kind, status: 'pending', classId: cls.id, learningAreaId: area.id, termId: term.id, paper: dto.paper, teacherUserId: dto.teacherUserId },
    });
    const names = await this.usersById(actor.schoolId, [row.teacherUserId, row.requestedByUserId]);
    return this.delegationView(row, names, area.name, cls.name);
  }

  async decide(actor: Actor, id: string, action: 'approve' | 'reject' | 'revoke', dto: DecisionDto) {
    const row = await this.delegations.findOne({ where: { id, schoolId: actor.schoolId } });
    if (!row) throw new NotFoundException('Request not found');
    const was = row.status;
    const now = new Date();
    if (action === 'approve') {
      if (row.status !== 'pending') throw new ConflictException('This request is not waiting for a decision.');
      row.status = 'approved';
      row.approvedByUserId = actor.userId;
      row.approvedAt = now;
      row.expiresAt = new Date(now.getTime() + APPROVAL_DAYS * DAY_MS);
    } else if (action === 'reject') {
      if (row.status !== 'pending') throw new ConflictException('This request is not waiting for a decision.');
      row.status = 'rejected';
    } else {
      if (row.status !== 'approved') throw new ConflictException('Only an approved request can be revoked.');
      row.status = 'revoked';
    }
    row.decidedByUserId = actor.userId;
    row.decidedAt = now;
    row.decisionNote = dto.note?.trim() || null;
    const saved = await this.delegations.save(row);
    await this.audit.record(actor, {
      action: action === 'approve' ? 'approve' : action === 'reject' ? 'reject' : 'other',
      table: 'mark_delegations',
      recordId: saved.id,
      oldValue: { status: was },
      newValue: { status: saved.status, decision: action, approvedByUserId: saved.approvedByUserId, expiresAt: saved.expiresAt, note: saved.decisionNote },
    });
    const [classRow, areaRow] = await Promise.all([this.classes.findOne({ where: { id: saved.classId } }), this.areas.findOne({ where: { id: saved.learningAreaId } })]);
    const names = await this.usersById(actor.schoolId, [saved.teacherUserId, saved.requestedByUserId, saved.approvedByUserId, saved.decidedByUserId]);
    return this.delegationView(saved, names, areaRow?.name ?? '', classRow?.name ?? '');
  }

  // ---------- EOT stage

  async getStage(actor: Actor, q: StageDto) {
    const cls = await this.classOf(actor.schoolId, q.classId);
    const term = await this.termOf(actor.schoolId, q.termId);
    const row = await this.stages.findOne({ where: { schoolId: actor.schoolId, classId: cls.id, termId: term.id } });
    return {
      classId: cls.id,
      termId: term.id,
      stage: row?.stage ?? 'mot',
      eotOpenedAt: row?.eotOpenedAt ?? null,
      eotClosedAt: row?.eotClosedAt ?? null,
    };
  }

  async openEot(actor: Actor, dto: StageDto) {
    return this.moveStage(actor, dto, 'open');
  }

  async closeEot(actor: Actor, dto: StageDto) {
    return this.moveStage(actor, dto, 'close');
  }

  private async moveStage(actor: Actor, dto: StageDto, action: 'open' | 'close') {
    const cls = await this.classOf(actor.schoolId, dto.classId);
    const term = await this.termOf(actor.schoolId, dto.termId);
    await this.school.assertTermOpen(actor.schoolId, term.id);
    let row = await this.stages.findOne({ where: { schoolId: actor.schoolId, classId: cls.id, termId: term.id } });
    const was = row?.stage ?? 'mot';
    const now = new Date();
    if (action === 'open') {
      if (was === 'eot') throw new ConflictException(`EOT is already open for ${cls.name}.`);
      row ??= this.stages.create({ schoolId: actor.schoolId, classId: cls.id, termId: term.id, stage: 'mot' });
      row.stage = 'eot';
      row.eotOpenedByUserId = actor.userId;
      row.eotOpenedAt = now;
    } else {
      if (was !== 'eot') throw new ConflictException(`EOT is not open for ${cls.name}.`);
      row!.stage = 'closed';
      row!.eotClosedByUserId = actor.userId;
      row!.eotClosedAt = now;
    }
    const saved = await this.stages.save(row!);
    await this.audit.record(actor, {
      action: action === 'open' ? 'open' : 'close',
      table: 'report_stages',
      recordId: saved.id,
      oldValue: { stage: was },
      newValue: { stage: saved.stage, classId: cls.id, termId: term.id },
    });
    return { classId: cls.id, termId: term.id, stage: saved.stage };
  }

  // ---------- dashboard

  async dashboard(actor: Actor, q: TermQueryDto) {
    const term = await this.termOf(actor.schoolId, q.termId);
    const [classRows, areaRows, assignmentRows, learnerRows, markRows, stageRows] = await Promise.all([
      this.classes.find({ where: { schoolId: actor.schoolId }, order: { level: 'ASC', name: 'ASC' } }),
      this.areas.find({ where: { schoolId: actor.schoolId }, order: { name: 'ASC' } }),
      this.assignments.find({ where: { schoolId: actor.schoolId } }),
      this.learners.find({ where: { schoolId: actor.schoolId, status: 'active' } }),
      this.marks.find({ where: { schoolId: actor.schoolId, termId: term.id } }),
      this.stages.find({ where: { schoolId: actor.schoolId, termId: term.id } }),
    ]);
    const names = await this.usersById(actor.schoolId, assignmentRows.map((a) => a.teacherUserId));
    const assignmentsByKey = new Map<string, SubjectAssignment[]>();
    for (const a of assignmentRows) {
      const key = `${a.classId}|${a.learningAreaId}`;
      assignmentsByKey.set(key, [...(assignmentsByKey.get(key) ?? []), a]);
    }
    const stageByClass = new Map(stageRows.map((s) => [s.classId, s.stage]));
    const learnersByClass = new Map<string, Learner[]>();
    for (const l of learnerRows) learnersByClass.set(l.classId ?? '', [...(learnersByClass.get(l.classId ?? '') ?? []), l]);
    const marksByKey = new Map(markRows.map((m) => [`${m.learnerId}|${m.learningAreaId}`, m]));

    const classes = classRows.map((c) => {
      const stage = stageByClass.get(c.id) ?? 'mot';
      const report: ReportType = stage === 'mot' ? 'MOT' : 'EOT';
      const ls = learnersByClass.get(c.id) ?? [];
      const subjects = areaRows
        .filter((a) => assignmentsByKey.has(`${c.id}|${a.id}`) || !a.levels || a.levels.length === 0 || a.levels.includes(c.level))
        .map((a) => {
          const teachers = assignmentsByKey.get(`${c.id}|${a.id}`) ?? [];
          const pendingOf = (l: Learner) => pendingByPaper(report, marksByKey.get(`${l.id}|${a.id}`));
          // Empty cells still to enter, per paper. Each paper's AOIs and marks count on that paper.
          const papers = PAPERS.map((p) => {
            const onPaper = teachers.filter((t) => t.paper === p);
            const pending = ls.reduce((sum, l) => sum + (p === 1 ? pendingOf(l).p1 : pendingOf(l).p2), 0);
            return { paper: p, initials: paperInitials(onPaper.map((t) => this.nameOf(names, t.teacherUserId))), pending };
          });
          const someoneMissing = PAPERS.some((p) => !teachers.some((t) => t.paper === p));
          let status: 'Complete' | 'Pending' | 'No teacher' = 'Complete';
          if (teachers.length === 0 || someoneMissing) status = 'No teacher';
          else if (papers.some((p) => p.pending > 0)) status = 'Pending';
          return { learningAreaId: a.id, subject: a.name, papers, status };
        });
      return {
        classId: c.id,
        className: c.name,
        level: c.level,
        stage,
        inClass: ls.length,
        subjects,
        pendingTotal: subjects.filter((s) => s.status === 'Pending').length,
      };
    });
    return { termId: term.id, termName: term.name, classes };
  }

  // ---------- comments

  async listComments(actor: Actor, q: ClassTermQueryDto) {
    const cls = await this.classOf(actor.schoolId, q.classId);
    await this.termOf(actor.schoolId, q.termId);
    const ls = await this.activeLearnersOf(actor.schoolId, cls.id);
    const rows = ls.length
      ? await this.comments.find({ where: { schoolId: actor.schoolId, termId: q.termId, learnerId: In(ls.map((l) => l.id)) } })
      : [];
    const byLearner = new Map(rows.map((r) => [r.learnerId, r]));
    return {
      classId: cls.id,
      className: cls.name,
      termId: q.termId,
      canWriteClassTeacher: cls.classTeacherId === actor.userId,
      canWriteHead: actor.roles.includes('head_teacher'),
      rows: ls.map((l) => ({
        learnerId: l.id,
        name: learnerName(l),
        admissionNo: l.admissionNo,
        classTeacherComment: byLearner.get(l.id)?.classTeacherComment ?? '',
        headTeacherComment: byLearner.get(l.id)?.headTeacherComment ?? '',
      })),
    };
  }

  async saveComment(actor: Actor, dto: CommentDto) {
    const learner = await this.learners.findOne({ where: { id: dto.learnerId, schoolId: actor.schoolId } });
    if (!learner) throw new NotFoundException('Learner not found');
    await this.termOf(actor.schoolId, dto.termId);
    const cls = learner.classId ? await this.classes.findOne({ where: { id: learner.classId, schoolId: actor.schoolId } }) : null;
    const isClassTeacher = !!cls && cls.classTeacherId === actor.userId;
    const isHead = actor.roles.includes('head_teacher');
    if (dto.classTeacherComment !== undefined && !isClassTeacher) {
      throw new ForbiddenException('Only the class teacher of this learner can write the class teacher comment.');
    }
    if (dto.headTeacherComment !== undefined && !isHead) {
      throw new ForbiddenException('Only the head teacher can write the head teacher comment.');
    }
    let row = await this.comments.findOne({ where: { schoolId: actor.schoolId, learnerId: learner.id, termId: dto.termId } });
    const before = row ? { classTeacherComment: row.classTeacherComment, headTeacherComment: row.headTeacherComment } : null;
    row ??= this.comments.create({ schoolId: actor.schoolId, learnerId: learner.id, termId: dto.termId, classTeacherComment: null, headTeacherComment: null });
    if (dto.classTeacherComment !== undefined) {
      row.classTeacherComment = dto.classTeacherComment.trim() || null;
      row.classTeacherCommentBy = actor.userId;
    }
    if (dto.headTeacherComment !== undefined) {
      row.headTeacherComment = dto.headTeacherComment.trim() || null;
      row.headTeacherCommentBy = actor.userId;
    }
    const saved = await this.comments.save(row);
    await this.audit.record(actor, {
      action: before ? 'update' : 'create',
      table: 'report_comments',
      recordId: saved.id,
      oldValue: before,
      newValue: { classTeacherComment: saved.classTeacherComment, headTeacherComment: saved.headTeacherComment },
    });
    return { learnerId: learner.id, termId: dto.termId, classTeacherComment: saved.classTeacherComment ?? '', headTeacherComment: saved.headTeacherComment ?? '' };
  }

  // ---------- report data

  private async prepareTerm(schoolId: string, termId: string): Promise<TermContext> {
    const term = await this.termOf(schoolId, termId);
    const [year, school, nextTerms, headRoles] = await Promise.all([
      this.years.findOne({ where: { id: term.yearId, schoolId } }),
      this.schools.findOne({ where: { id: schoolId } }),
      this.terms.find({ where: { schoolId, yearId: term.yearId, ordinal: MoreThan(term.ordinal) }, order: { ordinal: 'ASC' }, take: 1 }),
      this.roles.find({ where: { schoolId, roleCode: 'head_teacher' } }),
    ]);
    if (!school) throw new NotFoundException('School not found');
    const settings = school.settings ?? {};
    const heads = await this.usersById(schoolId, headRoles.map((r) => r.userId));
    const activeHead = [...heads.values()].filter((u) => u.status === 'active').sort((a, b) => a.fullName.localeCompare(b.fullName))[0];
    const yearNo = year && /^\d{4}$/.test(year.name) ? Number(year.name) : Number(String(term.startsOn).slice(0, 4));
    const addressLine = [settings.address?.trim(), settings.phone?.trim() ? `Tel ${settings.phone.trim()}` : ''].filter(Boolean).join(' - ');
    const gradeKey = settings.reportGrades?.length ? settings.reportGrades : DEFAULT_REPORT_GRADES;
    return {
      schoolId,
      term,
      yearNo,
      school: { name: school.name, addressLine, motto: settings.motto?.trim() || DEFAULT_MOTTO, gradeKey },
      nextTermLine: nextTerms[0] ? longDate(nextTerms[0].startsOn) : '',
      headName: activeHead?.fullName ?? settings.headTeacherName ?? '',
    };
  }

  private async classContext(tc: TermContext, cls: SchoolClass, report: ReportType): Promise<ClassContext> {
    const schoolId = tc.schoolId;
    const termId = tc.term.id;
    const assignmentRows = await this.assignments.find({ where: { schoolId, classId: cls.id } });
    const areaIds = assignmentRows.map((a) => a.learningAreaId);
    const areaRows = areaIds.length ? await this.areas.find({ where: { schoolId, id: In(areaIds) } }) : [];
    const areaById = new Map(areaRows.map((a) => [a.id, a]));
    const teachers = await this.usersById(schoolId, [...assignmentRows.map((a) => a.teacherUserId), cls.classTeacherId]);
    const subjectIds = [...new Set(assignmentRows.map((a) => a.learningAreaId))];
    const subjects: SubjectInput[] = subjectIds
      .map((areaId) => {
        const onPaper = (p: Paper) => paperInitials(assignmentRows.filter((a) => a.learningAreaId === areaId && a.paper === p).map((a) => this.nameOf(teachers, a.teacherUserId)));
        return { learningAreaId: areaId, name: areaById.get(areaId)?.name ?? '—', paper1Initials: onPaper(1), paper2Initials: onPaper(2) };
      })
      .sort((a, b) => a.name.localeCompare(b.name));
    const learners = await this.activeLearnersOf(schoolId, cls.id);
    const ids = learners.map((l) => l.id);
    const markRows = ids.length ? await this.marks.find({ where: { schoolId, termId, classId: cls.id } }) : [];
    const marksByLearner = new Map<string, Record<string, RawMarks>>();
    for (const m of markRows) {
      const bucket = marksByLearner.get(m.learnerId) ?? {};
      bucket[m.learningAreaId] = snapshot(m) as RawMarks;
      marksByLearner.set(m.learnerId, bucket);
    }
    const commentRows = ids.length ? await this.comments.find({ where: { schoolId, termId, learnerId: In(ids) } }) : [];
    const invoiceRows = ids.length ? await this.invoices.find({ where: { schoolId, termId, learnerId: In(ids) } }) : [];
    const balances = new Map<string, number>();
    for (const inv of invoiceRows) balances.set(inv.learnerId, (balances.get(inv.learnerId) ?? 0) + (Number(inv.amountDue) - Number(inv.amountPaid)));
    const inputs: LearnerInput[] = learners.map((l) => ({ learnerId: l.id, marks: marksByLearner.get(l.id) ?? {} }));
    const result = computeClass(report, subjects, inputs, tc.school.gradeKey);
    return {
      cls,
      stage: await this.stageOf(schoolId, cls.id, termId),
      subjects,
      learners,
      result,
      comments: new Map(commentRows.map((c) => [c.learnerId, c])),
      balances,
      classTeacherName: this.nameOf(teachers, cls.classTeacherId) ?? '',
      marksByLearner,
    };
  }

  // Page data for each learner, with a QR image. The QR encodes {APP_URL}verify/{token}.
  private async pagesFor(tc: TermContext, ctx: ClassContext, learnerIds: string[], report: ReportType): Promise<ReportPageData[]> {
    const out: ReportPageData[] = [];
    const base = config.appUrl.replace(/\/+$/, '');
    for (const id of learnerIds) {
      const learner = ctx.learners.find((l) => l.id === id);
      const lr = ctx.result.learners.find((r) => r.learnerId === id);
      if (!learner || !lr) continue;
      const token = makeVerifyToken(report, tc.term.id, learner.id);
      const qrPng = await QRCode.toBuffer(`${base}/verify/${token}`, { type: 'png', margin: 0, width: 220, errorCorrectionLevel: 'M' });
      out.push(this.pageFrom(tc, ctx, learner, lr, report, qrPng));
    }
    return out;
  }

  private pageFrom(tc: TermContext, ctx: ClassContext, learner: Learner, lr: LearnerResult, report: ReportType, qrPng: Buffer): ReportPageData {
    const comments = ctx.comments.get(learner.id);
    const subjects: ReportSubjectLine[] = lr.rows.map((r) => {
      // The MOT total is the MOT out of 20 plus the MOT out of 80, as the MOT report defines it. It is shown on the EOT report only.
      const mot = computeSubject('MOT', r.marks, tc.school.gradeKey);
      return {
        name: r.name,
        paper1Initials: r.paper1Initials,
        paper2Initials: r.paper2Initials,
        // Each paper shows its own AOI marks, as on the sample. Avg and Out of 20 use the AOIs of both papers.
        aoiP1: aoiCells(r.marks, 1, report),
        aoiP2: aoiCells(r.marks, 2, report),
        avg: orBlank(r.calc.avg, 2),
        out20: orBlank(r.calc.out20, 1),
        paper1: markText(report === 'MOT' ? r.marks.mot1 : r.marks.eot1),
        paper2: markText(report === 'MOT' ? r.marks.mot2 : r.marks.eot2),
        out80: orBlank(r.calc.out80, 1),
        // The subject total says Pending until both papers and the AOIs are in.
        total: r.calc.total === null ? 'Pending' : fmt(r.calc.total, 1),
        grade: r.calc.grade ?? '',
        descriptor: r.calc.descriptor ?? '',
        motPaper1: report === 'EOT' ? markText(r.marks.mot1) : '',
        motPaper2: report === 'EOT' ? markText(r.marks.mot2) : '',
        motTotal: report === 'EOT' ? (mot.total === null ? 'Pending' : fmt(mot.total, 1)) : '',
      };
    });
    const ordinalNo = tc.term.ordinal;
    const yearNo = tc.yearNo;
    return {
      reportType: report,
      title: reportTitle(report, ordinalNo, yearNo),
      schoolName: tc.school.name,
      addressLine: tc.school.addressLine,
      motto: tc.school.motto,
      learner: {
        name: learnerName(learner),
        className: ctx.cls.name,
        lin: learner.admissionNo,
        term: `${romanOrdinal(ordinalNo)}, ${yearNo}`,
        sex: learner.gender === 'female' ? 'F' : 'M',
        inClass: String(ctx.result.inClass),
      },
      total: lr.totalText,
      average: lr.averageText,
      position: lr.positionText,
      subjects,
      gradeKey: gradeKeyRows(tc.school.gradeKey),
      classTeacherComment: comments?.classTeacherComment ?? '',
      headTeacherComment: comments?.headTeacherComment ?? '',
      nextTermLine: tc.nextTermLine ? `Next term begins ${tc.nextTermLine}` : '',
      feesLine: balanceText(ctx.balances.get(learner.id) ?? 0),
      classTeacherName: ctx.classTeacherName,
      headTeacherName: tc.headName,
      qrPng,
    };
  }

  // Preview for the DOS screen: the same data as the PDF, without the image.
  async learnerReport(actor: Actor, learnerId: string, q: ReportQueryDto) {
    const learner = await this.learners.findOne({ where: { id: learnerId, schoolId: actor.schoolId } });
    if (!learner || !learner.classId) throw new NotFoundException('Learner not found');
    const tc = await this.prepareTerm(actor.schoolId, q.termId);
    const cls = await this.classOf(actor.schoolId, learner.classId);
    const ctx = await this.classContext(tc, cls, q.reportType);
    if (!ctx.learners.some((l) => l.id === learner.id)) throw new BadRequestException('This learner is not active in the class.');
    const token = makeVerifyToken(q.reportType, tc.term.id, learner.id);
    const lr = ctx.result.learners.find((r) => r.learnerId === learner.id) as LearnerResult;
    const { qrPng, ...data } = this.pageFrom(tc, ctx, learner, lr, q.reportType, Buffer.alloc(0));
    void qrPng;
    return {
      ...data,
      verifyUrl: `${config.appUrl.replace(/\/+$/, '')}/verify/${token}`,
      classComplete: ctx.result.classComplete,
      pendingEntries: ctx.result.learners.find((r) => r.learnerId === learner.id)?.missing ?? 0,
    };
  }

  // ---------- print

  async print(actor: Actor, dto: PrintDto): Promise<{ filename: string; contentType: string; body: Buffer }> {
    const tc = await this.prepareTerm(actor.schoolId, dto.termId);
    const report = dto.reportType;
    const yearNo = tc.yearNo;
    const ordinalNo = tc.term.ordinal;

    if (dto.scope === 'learner') {
      if (!dto.learnerId) throw new BadRequestException('Choose a learner to print.');
      const learner = await this.learners.findOne({ where: { id: dto.learnerId, schoolId: actor.schoolId } });
      if (!learner || !learner.classId) throw new NotFoundException('Learner not found');
      const cls = await this.classOf(actor.schoolId, learner.classId);
      const ctx = await this.classContext(tc, cls, report);
      if (!ctx.learners.some((l) => l.id === learner.id)) throw new BadRequestException('This learner is not active in the class.');
      const pages = await this.pagesFor(tc, ctx, [learner.id], report);
      const body = await renderReportPdf(pages);
      await this.recordPrint(actor, dto, 1);
      return {
        filename: reportFileName(cls.name, report, ordinalNo, yearNo, learner.admissionNo),
        contentType: 'application/pdf',
        body,
      };
    }

    let classes: SchoolClass[];
    let scopeLabel: string;
    if (dto.scope === 'stream') {
      if (!dto.classId) throw new BadRequestException('Choose a class to print.');
      classes = [await this.classOf(actor.schoolId, dto.classId)];
      scopeLabel = classes[0].name;
    } else if (dto.scope === 'class') {
      if (!dto.level) throw new BadRequestException('Choose a level to print.');
      classes = await this.classes.find({ where: { schoolId: actor.schoolId, level: dto.level }, order: { name: 'ASC' } });
      scopeLabel = levelLabel(dto.level);
    } else {
      classes = await this.classes.find({ where: { schoolId: actor.schoolId }, order: { level: 'ASC', name: 'ASC' } });
      scopeLabel = 'All_classes';
    }
    if (classes.length === 0) throw new NotFoundException('No class to print');

    const entries: { name: string; data: Buffer }[] = [];
    let pageCount = 0;
    for (const cls of classes) {
      const ctx = await this.classContext(tc, cls, report);
      if (ctx.learners.length === 0) continue;
      const pages = await this.pagesFor(tc, ctx, ctx.learners.map((l) => l.id), report);
      pageCount += pages.length;
      entries.push({ name: reportFileName(cls.name, report, ordinalNo, yearNo), data: await renderReportPdf(pages) });
    }
    if (entries.length === 0) throw new NotFoundException('No learners to print in this selection');
    await this.recordPrint(actor, dto, pageCount);
    return {
      filename: zipFileName(report, ordinalNo, yearNo, scopeLabel),
      contentType: 'application/zip',
      body: await zipBuffers(entries),
    };
  }

  private async recordPrint(actor: Actor, dto: PrintDto, pages: number) {
    await this.audit.record(actor, {
      action: 'generate',
      table: 'term_reports',
      recordId: null,
      newValue: { reportType: dto.reportType, scope: dto.scope, termId: dto.termId, classId: dto.classId ?? null, level: dto.level ?? null, learnerId: dto.learnerId ?? null, pages },
    });
  }

  // ---------- public verification

  async verify(token: string) {
    const parsed = readVerifyToken(token);
    if (!parsed) throw new NotFoundException('This report could not be verified.');
    const learner = await this.learners.findOne({ where: { id: parsed.learnerId } });
    if (!learner) throw new NotFoundException('This report could not be verified.');
    const [school, term, cls] = await Promise.all([
      this.schools.findOne({ where: { id: learner.schoolId } }),
      this.terms.findOne({ where: { id: parsed.termId, schoolId: learner.schoolId } }),
      learner.classId ? this.classes.findOne({ where: { id: learner.classId, schoolId: learner.schoolId } }) : Promise.resolve(null),
    ]);
    if (!school || !term) throw new NotFoundException('This report could not be verified.');
    const year = Number(String(term.startsOn).slice(0, 4));
    return {
      genuine: true,
      schoolName: school.name,
      learnerName: learnerName(learner),
      className: cls?.name ?? '',
      termName: `${romanOrdinal(term.ordinal)}, ${year}`,
      reportType: parsed.report,
    };
  }
}
