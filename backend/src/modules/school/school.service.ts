import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { LessThanOrEqual, MoreThanOrEqual, Repository } from 'typeorm';
import { AuditService } from '../../common/audit/audit.service';
import { Actor } from '../../common/decorators';
import { DEFAULT_GRADE_BANDS, GradeBand, yearOf } from '../../common/util';
import { AcademicYear, LearningArea, School, SchoolClass, Term } from './school.entities';
import {
  CreateAreaDto,
  CreateClassDto,
  CreateTermDto,
  CreateYearDto,
  GradeBandsDto,
  UpdateAreaDto,
  UpdateClassDto,
  UpdateSchoolDto,
  UpdateTermDto,
  UpdateYearDto,
} from './dto';

@Injectable()
export class SchoolService {
  constructor(
    @InjectRepository(School) private readonly schools: Repository<School>,
    @InjectRepository(AcademicYear) private readonly years: Repository<AcademicYear>,
    @InjectRepository(Term) private readonly terms: Repository<Term>,
    @InjectRepository(SchoolClass) private readonly classes: Repository<SchoolClass>,
    @InjectRepository(LearningArea) private readonly areas: Repository<LearningArea>,
    private readonly audit: AuditService,
  ) {}

  async getSchool(schoolId: string): Promise<School & { gradeBands: GradeBand[] }> {
    const school = await this.schools.findOne({ where: { id: schoolId } });
    if (!school) throw new NotFoundException('School not found');
    return { ...school, gradeBands: school.settings.gradeBands ?? DEFAULT_GRADE_BANDS };
  }

  async updateSchool(actor: Actor, dto: UpdateSchoolDto): Promise<School> {
    const school = await this.getSchool(actor.schoolId);
    const before = { name: school.name, emisNumber: school.emisNumber, settings: school.settings };
    if (dto.name !== undefined) school.name = dto.name;
    if (dto.emisNumber !== undefined) school.emisNumber = dto.emisNumber || null;
    school.settings = {
      ...school.settings,
      ...(dto.address !== undefined ? { address: dto.address } : {}),
      ...(dto.phone !== undefined ? { phone: dto.phone } : {}),
      ...(dto.headTeacherName !== undefined ? { headTeacherName: dto.headTeacherName } : {}),
      ...(dto.receiptPrefix !== undefined ? { receiptPrefix: dto.receiptPrefix } : {}),
    };
    const saved = await this.schools.save(school);
    await this.audit.record(actor, { action: 'update', table: 'schools', recordId: saved.id, oldValue: before, newValue: { name: saved.name, emisNumber: saved.emisNumber, settings: saved.settings } });
    return saved;
  }

  async setGradeBands(actor: Actor, dto: GradeBandsDto): Promise<GradeBand[]> {
    const school = await this.getSchool(actor.schoolId);
    const before = school.gradeBands;
    const bands = dto.bands.map((b) => ({ min: b.min, grade: b.grade, label: b.label }));
    if (!bands.some((b) => b.min === 0)) throw new BadRequestException('The lowest band must start at 0');
    school.settings = { ...school.settings, gradeBands: bands };
    await this.schools.save(school);
    await this.audit.record(actor, { action: 'update', table: 'schools', recordId: school.id, oldValue: { gradeBands: before }, newValue: { gradeBands: bands } });
    return bands;
  }

  listYears(schoolId: string) {
    return this.years.find({ where: { schoolId }, order: { startsOn: 'DESC' } });
  }

  async createYear(actor: Actor, dto: CreateYearDto): Promise<AcademicYear> {
    const row = await this.years.save(this.years.create({ schoolId: actor.schoolId, ...dto }));
    await this.audit.record(actor, { action: 'create', table: 'academic_years', recordId: row.id, newValue: dto });
    return row;
  }

  listTerms(schoolId: string, yearId?: string) {
    return this.terms.find({ where: yearId ? { schoolId, yearId } : { schoolId }, order: { startsOn: 'DESC', ordinal: 'ASC' } });
  }

  async createTerm(actor: Actor, dto: CreateTermDto): Promise<Term> {
    const year = await this.years.findOne({ where: { id: dto.yearId, schoolId: actor.schoolId } });
    if (!year) throw new BadRequestException('Year not found for this school');
    if (year.isClosed) throw new BadRequestException(`${year.name} is closed. Open the year first.`);
    if (dto.startsOn < year.startsOn || dto.endsOn > year.endsOn) {
      throw new BadRequestException('Term dates must fall inside the academic year');
    }
    const row = await this.terms.save(this.terms.create({ schoolId: actor.schoolId, ...dto }));
    await this.audit.record(actor, { action: 'create', table: 'terms', recordId: row.id, newValue: dto });
    return row;
  }

  async setCurrentTerm(actor: Actor, termId: string): Promise<Term> {
    const term = await this.terms.findOne({ where: { id: termId, schoolId: actor.schoolId } });
    if (!term) throw new NotFoundException('Term not found');
    await this.terms.manager.transaction(async (m) => {
      await m.getRepository(Term).update({ schoolId: actor.schoolId }, { isCurrent: false });
      await m.getRepository(Term).update({ id: term.id, schoolId: actor.schoolId }, { isCurrent: true });
    });
    await this.audit.record(actor, { action: 'update', table: 'terms', recordId: term.id, oldValue: { isCurrent: term.isCurrent }, newValue: { isCurrent: true } });
    return { ...term, isCurrent: true };
  }

  async currentTerm(schoolId: string): Promise<Term> {
    const term = await this.terms.findOne({ where: { schoolId, isCurrent: true } });
    if (!term) throw new BadRequestException('No current term is set. Set one under School setup.');
    return term;
  }

  listClasses(schoolId: string, level?: string) {
    return this.classes.find({ where: level ? { schoolId, level } : { schoolId }, order: { level: 'ASC', name: 'ASC' } });
  }

  async createClass(actor: Actor, dto: CreateClassDto): Promise<SchoolClass> {
    const row = await this.classes.save(
      this.classes.create({
        schoolId: actor.schoolId,
        level: dto.level,
        stream: dto.stream ?? null,
        name: dto.name,
        classTeacherId: dto.classTeacherId ?? null,
      }),
    );
    await this.audit.record(actor, { action: 'create', table: 'school_classes', recordId: row.id, newValue: dto });
    return row;
  }

  async updateClass(actor: Actor, id: string, dto: UpdateClassDto): Promise<SchoolClass> {
    const row = await this.classes.findOne({ where: { id, schoolId: actor.schoolId } });
    if (!row) throw new NotFoundException('Class not found');
    const before = { level: row.level, stream: row.stream, name: row.name, classTeacherId: row.classTeacherId };
    if (dto.name !== undefined && dto.name !== row.name) {
      await this.ensureUnique(this.classes, actor.schoolId, { name: dto.name }, id, `A class called ${dto.name} already exists.`);
      row.name = dto.name;
    }
    if (dto.level !== undefined) row.level = dto.level;
    if (dto.stream !== undefined) row.stream = dto.stream.trim() || null;
    if (dto.classTeacherId !== undefined) row.classTeacherId = dto.classTeacherId;
    const saved = await this.classes.save(row);
    await this.audit.record(actor, {
      action: 'update',
      table: 'school_classes',
      recordId: id,
      oldValue: before,
      newValue: { level: saved.level, stream: saved.stream, name: saved.name, classTeacherId: saved.classTeacherId },
    });
    return saved;
  }

  // Edits a year. Its terms must still fall inside the new dates.
  async updateYear(actor: Actor, id: string, dto: UpdateYearDto): Promise<AcademicYear> {
    const year = await this.years.findOne({ where: { id, schoolId: actor.schoolId } });
    if (!year) throw new NotFoundException('Year not found');
    const before = { name: year.name, startsOn: year.startsOn, endsOn: year.endsOn };
    const startsOn = dto.startsOn ?? year.startsOn;
    const endsOn = dto.endsOn ?? year.endsOn;
    if (endsOn < startsOn) throw new BadRequestException('The end date comes before the start date');
    if (dto.name !== undefined && dto.name !== year.name) {
      await this.ensureUnique(this.years, actor.schoolId, { name: dto.name }, id, `A year called ${dto.name} already exists.`);
    }
    const outside = (await this.terms.find({ where: { schoolId: actor.schoolId, yearId: id } })).filter((t) => t.startsOn < startsOn || t.endsOn > endsOn);
    if (outside.length) {
      throw new BadRequestException(`Move these terms inside the new dates first: ${outside.map((t) => t.name).join(', ')}`);
    }
    year.name = dto.name ?? year.name;
    year.startsOn = startsOn;
    year.endsOn = endsOn;
    const saved = await this.years.save(year);
    await this.audit.record(actor, { action: 'update', table: 'academic_years', recordId: id, oldValue: before, newValue: { name: saved.name, startsOn, endsOn } });
    return saved;
  }

  // Edits a term. Its position in the year must stay unique and its dates must fall inside the year.
  async updateTerm(actor: Actor, id: string, dto: UpdateTermDto): Promise<Term> {
    const term = await this.terms.findOne({ where: { id, schoolId: actor.schoolId } });
    if (!term) throw new NotFoundException('Term not found');
    const year = await this.years.findOne({ where: { id: term.yearId, schoolId: actor.schoolId } });
    if (!year) throw new NotFoundException('Year not found');
    const before = { name: term.name, ordinal: term.ordinal, startsOn: term.startsOn, endsOn: term.endsOn };
    const startsOn = dto.startsOn ?? term.startsOn;
    const endsOn = dto.endsOn ?? term.endsOn;
    if (endsOn < startsOn) throw new BadRequestException('The end date comes before the start date');
    if (startsOn < year.startsOn || endsOn > year.endsOn) throw new BadRequestException('Term dates must fall inside the academic year');
    const ordinal = dto.ordinal ?? term.ordinal;
    if (ordinal !== term.ordinal) {
      await this.ensureUnique(this.terms, actor.schoolId, { yearId: term.yearId, ordinal }, id, 'Another term already takes that position in this year.');
    }
    term.name = dto.name ?? term.name;
    term.ordinal = ordinal;
    term.startsOn = startsOn;
    term.endsOn = endsOn;
    const saved = await this.terms.save(term);
    await this.audit.record(actor, { action: 'update', table: 'terms', recordId: id, oldValue: before, newValue: { name: saved.name, ordinal, startsOn, endsOn } });
    return saved;
  }

  // Closing a year closes all of its terms. Opening a year leaves its terms as they are, so each term is opened on purpose.
  async setYearClosed(actor: Actor, id: string, closed: boolean): Promise<AcademicYear> {
    const year = await this.years.findOne({ where: { id, schoolId: actor.schoolId } });
    if (!year) throw new NotFoundException('Year not found');
    const was = year.isClosed;
    await this.years.manager.transaction(async (m) => {
      await m.getRepository(AcademicYear).update({ id, schoolId: actor.schoolId }, { isClosed: closed });
      if (closed) await m.getRepository(Term).update({ schoolId: actor.schoolId, yearId: id }, { isClosed: true });
    });
    await this.audit.record(actor, { action: closed ? 'close' : 'open', table: 'academic_years', recordId: id, oldValue: { isClosed: was }, newValue: { isClosed: closed } });
    return { ...year, isClosed: closed };
  }

  // A term cannot be opened while its year is closed.
  async setTermClosed(actor: Actor, id: string, closed: boolean): Promise<Term> {
    const term = await this.terms.findOne({ where: { id, schoolId: actor.schoolId } });
    if (!term) throw new NotFoundException('Term not found');
    if (!closed) {
      const year = await this.years.findOne({ where: { id: term.yearId, schoolId: actor.schoolId } });
      if (year?.isClosed) throw new BadRequestException(`${year.name} is closed. Open the year first.`);
    }
    const was = term.isClosed;
    await this.terms.update({ id, schoolId: actor.schoolId }, { isClosed: closed });
    await this.audit.record(actor, { action: closed ? 'close' : 'open', table: 'terms', recordId: id, oldValue: { isClosed: was }, newValue: { isClosed: closed } });
    return { ...term, isClosed: closed };
  }

  // Marks call this before they write. Fees do not, so invoices and payments still work in a closed term.
  async assertTermOpen(schoolId: string, termId: string): Promise<void> {
    const term = await this.terms.findOne({ where: { id: termId, schoolId } });
    if (term?.isClosed) {
      throw new ConflictException(`${term.name} is closed. Ask the head teacher to open it under School setup before changing marks.`);
    }
  }

  // Attendance is recorded by date, so a register for a day inside a closed term is refused.
  async assertDateOpen(schoolId: string, day: string): Promise<void> {
    const term = await this.terms.findOne({ where: { schoolId, isClosed: true, startsOn: LessThanOrEqual(day), endsOn: MoreThanOrEqual(day) } });
    if (term) {
      throw new ConflictException(`${term.name} is closed. Ask the head teacher to open it under School setup before changing attendance.`);
    }
  }

  async updateArea(actor: Actor, id: string, dto: UpdateAreaDto): Promise<LearningArea> {
    const row = await this.areas.findOne({ where: { id, schoolId: actor.schoolId } });
    if (!row) throw new NotFoundException('Learning area not found');
    const before = { code: row.code, name: row.name, department: row.department, curriculum: row.curriculum, levels: row.levels };
    if (dto.code !== undefined) {
      const code = dto.code.toUpperCase();
      if (code !== row.code) await this.ensureUnique(this.areas, actor.schoolId, { code }, id, `A learning area with code ${code} already exists.`);
      row.code = code;
    }
    if (dto.name !== undefined) row.name = dto.name;
    if (dto.department !== undefined) row.department = dto.department ?? '';
    if (dto.curriculum !== undefined) row.curriculum = dto.curriculum;
    if (dto.levels !== undefined) row.levels = dto.levels?.length ? dto.levels : null;
    const saved = await this.areas.save(row);
    await this.audit.record(actor, {
      action: 'update',
      table: 'learning_areas',
      recordId: id,
      oldValue: before,
      newValue: { code: saved.code, name: saved.name, department: saved.department, curriculum: saved.curriculum, levels: saved.levels },
    });
    return saved;
  }

  // Refuses a duplicate with a clear message instead of a database error.
  private async ensureUnique<T extends { id: string }>(repo: Repository<T>, schoolId: string, where: Record<string, unknown>, exceptId: string, message: string) {
    const clash = await repo.findOne({ where: { ...where, schoolId } as never });
    if (clash && clash.id !== exceptId) throw new ConflictException(message);
  }

  listAreas(schoolId: string) {
    return this.areas.find({ where: { schoolId }, order: { name: 'ASC' } });
  }

  async createArea(actor: Actor, dto: CreateAreaDto): Promise<LearningArea> {
    const row = await this.areas.save(
      this.areas.create({
        schoolId: actor.schoolId,
        code: dto.code.toUpperCase(),
        name: dto.name,
        department: dto.department ?? '',
        curriculum: dto.curriculum ?? 'UCE',
        levels: dto.levels ?? null,
      }),
    );
    await this.audit.record(actor, { action: 'create', table: 'learning_areas', recordId: row.id, newValue: dto });
    return row;
  }

  async getClass(schoolId: string, id: string): Promise<SchoolClass> {
    const row = await this.classes.findOne({ where: { id, schoolId } });
    if (!row) throw new NotFoundException('Class not found');
    return row;
  }

  async getArea(schoolId: string, id: string): Promise<LearningArea> {
    const row = await this.areas.findOne({ where: { id, schoolId } });
    if (!row) throw new NotFoundException('Learning area not found');
    return row;
  }

  yearOfTerm(term: Term): number {
    return yearOf(term.startsOn);
  }
}
