import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { AuditService } from '../../common/audit/audit.service';
import { Actor } from '../../common/decorators';
import { DEFAULT_GRADE_BANDS, GradeBand, yearOf } from '../../common/util';
import { AcademicYear, LearningArea, School, SchoolClass, Term } from './school.entities';
import { CreateAreaDto, CreateClassDto, CreateTermDto, CreateYearDto, GradeBandsDto, UpdateClassDto, UpdateSchoolDto } from './dto';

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
    const before = { name: row.name, classTeacherId: row.classTeacherId };
    if (dto.name !== undefined) row.name = dto.name;
    if (dto.classTeacherId !== undefined) row.classTeacherId = dto.classTeacherId;
    const saved = await this.classes.save(row);
    await this.audit.record(actor, { action: 'update', table: 'school_classes', recordId: id, oldValue: before, newValue: { name: saved.name, classTeacherId: saved.classTeacherId } });
    return saved;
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
