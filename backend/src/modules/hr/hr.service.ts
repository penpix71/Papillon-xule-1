import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { FindOptionsWhere, In, IsNull, LessThanOrEqual, MoreThanOrEqual, Not, Repository } from 'typeorm';
import { AuditService } from '../../common/audit/audit.service';
import { nextCounter, padNumber } from '../../common/counter';
import { Actor } from '../../common/decorators';
import { renderPdf } from '../../common/pdf';
import { Perm, requirePermission } from '../../common/permissions';
import { yearOf } from '../../common/util';
import { MessagingService } from '../messaging/messaging.service';
import { SchoolService } from '../school/school.service';
import { User } from '../users/user.entities';
import { LeaveRequest, StaffMember } from './hr.entities';
import { CreateStaffDto, HrShareDto, LeaveDto, UpdateStaffDto } from './dto';
import { inclusiveDays, parseIsoDate } from './hr.dates';

const isUnique = (e: unknown) => (e as { code?: string }).code === '23505';

// Personal identifiers. The audit log records that these changed, never their values (IT admin can read the audit log).
const REDACTED_FIELDS = new Set(['nssfNo', 'tin']);
const REDACTED = '[redacted]';
const EDITABLE_FIELDS = ['staffNo', 'userId', 'fullName', 'department', 'post', 'employmentType', 'startDate', 'endDate', 'nssfNo', 'tin'] as const;
type EditableField = (typeof EDITABLE_FIELDS)[number];

function csvCell(v: unknown): string {
  let s = v === null || v === undefined ? '' : String(v);
  // A cell that starts with a formula character could run as a formula in a spreadsheet, so it is prefixed.
  if (/^[=+\-@]/.test(s)) s = `'${s}`;
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

// The before and after values of the fields that changed. NSSF and TIN values are replaced by a marker.
function changes(before: Record<string, unknown>, after: Record<string, unknown>): { oldValue: Record<string, unknown>; newValue: Record<string, unknown> } {
  const oldValue: Record<string, unknown> = {};
  const newValue: Record<string, unknown> = {};
  for (const key of Object.keys(after)) {
    if (before[key] === after[key]) continue;
    const hide = REDACTED_FIELDS.has(key);
    oldValue[key] = hide ? REDACTED : before[key];
    newValue[key] = hide ? REDACTED : after[key];
  }
  return { oldValue, newValue };
}

function snapshot(row: StaffMember): Record<EditableField, unknown> {
  return {
    staffNo: row.staffNo,
    userId: row.userId,
    fullName: row.fullName,
    department: row.department,
    post: row.post,
    employmentType: row.employmentType,
    startDate: row.startDate,
    endDate: row.endDate,
    nssfNo: row.nssfNo,
    tin: row.tin,
  };
}

@Injectable()
export class HrService {
  constructor(
    @InjectRepository(StaffMember) private readonly staff: Repository<StaffMember>,
    @InjectRepository(LeaveRequest) private readonly leave: Repository<LeaveRequest>,
    @InjectRepository(User) private readonly users: Repository<User>,
    private readonly school: SchoolService,
    private readonly audit: AuditService,
    private readonly messaging: MessagingService,
  ) {}

  // status: 'active' = no end date yet, 'ended' = has an end date.
  async listStaff(actor: Actor, status?: string): Promise<StaffMember[]> {
    requirePermission(actor, Perm.hr.view);
    const where: FindOptionsWhere<StaffMember> = { schoolId: actor.schoolId };
    if (status === 'active') where.endDate = IsNull();
    if (status === 'ended') where.endDate = Not(IsNull());
    return this.staff.find({ where, order: { fullName: 'ASC' } });
  }

  async getStaff(actor: Actor, id: string): Promise<StaffMember> {
    requirePermission(actor, Perm.hr.view);
    const row = await this.findStaff(actor.schoolId, id);
    // The record holds NSSF and TIN numbers, so each look is logged.
    await this.audit.record(actor, { action: 'read', table: 'staff_members', recordId: id });
    return row;
  }

  async createStaff(actor: Actor, dto: CreateStaffDto): Promise<StaffMember> {
    requirePermission(actor, Perm.hr.edit);
    this.checkEmploymentDates(dto.startDate, dto.endDate ?? null);
    await this.checkLinkableUser(actor.schoolId, dto.userId ?? null);
    const year = yearOf(dto.startDate);
    try {
      return await this.staff.manager.transaction(async (m) => {
        const repo = m.getRepository(StaffMember);
        // When the school gives no staff number, the next one is made here (STF/2026/001).
        const staffNo = dto.staffNo ?? `STF/${year}/${padNumber(await nextCounter(m, actor.schoolId, `staff:${year}`), 3)}`;
        const row = await repo.save(
          repo.create({
            schoolId: actor.schoolId,
            staffNo,
            userId: dto.userId ?? null,
            fullName: dto.fullName,
            department: dto.department,
            post: dto.post,
            employmentType: dto.employmentType,
            startDate: dto.startDate,
            endDate: dto.endDate ?? null,
            nssfNo: dto.nssfNo ?? null,
            tin: dto.tin ?? null,
          }),
        );
        await this.audit.record(actor, { action: 'create', table: 'staff_members', recordId: row.id, newValue: { staffNo: row.staffNo, department: row.department, post: row.post } }, m);
        return row;
      });
    } catch (e) {
      if (isUnique(e)) throw new ConflictException('That staff number or login account is already in use');
      throw e;
    }
  }

  async updateStaff(actor: Actor, id: string, dto: UpdateStaffDto): Promise<StaffMember> {
    requirePermission(actor, Perm.hr.edit);
    const row = await this.findStaff(actor.schoolId, id);
    const before = snapshot(row);
    // Only the fields that were sent change. A null end date means the employment has no end yet.
    for (const field of EDITABLE_FIELDS) {
      const value = (dto as Record<string, unknown>)[field];
      if (value !== undefined) (row as unknown as Record<string, unknown>)[field] = value;
    }
    this.checkEmploymentDates(row.startDate, row.endDate);
    if (dto.userId !== undefined) await this.checkLinkableUser(actor.schoolId, dto.userId, id);
    const after = snapshot(row);
    const diff = changes(before, after);
    if (Object.keys(diff.newValue).length === 0) return row;
    try {
      const saved = await this.staff.save(row);
      await this.audit.record(actor, { action: 'update', table: 'staff_members', recordId: id, oldValue: diff.oldValue, newValue: diff.newValue });
      return saved;
    } catch (e) {
      if (isUnique(e)) throw new ConflictException('That staff number or login account is already in use');
      throw e;
    }
  }

  async listLeave(actor: Actor, filter: { staffId?: string; status?: string }) {
    requirePermission(actor, Perm.hr.view);
    const rows = await this.leave.find({
      where: {
        schoolId: actor.schoolId,
        ...(filter.staffId ? { staffId: filter.staffId } : {}),
        ...(filter.status ? { status: filter.status } : {}),
      },
      order: { startDate: 'DESC' },
      take: 300,
    });
    const people = rows.length ? await this.staff.find({ where: { schoolId: actor.schoolId, id: In([...new Set(rows.map((r) => r.staffId))]) } }) : [];
    const names = new Map(people.map((p) => [p.id, { staffNo: p.staffNo, staffName: p.fullName }]));
    return rows.map((r) => ({ ...r, ...(names.get(r.staffId) ?? { staffNo: '', staffName: '' }) }));
  }

  async requestLeave(actor: Actor, dto: LeaveDto): Promise<LeaveRequest> {
    requirePermission(actor, Perm.hr.edit);
    const member = await this.findStaff(actor.schoolId, dto.staffId);
    const days = inclusiveDays(dto.startDate, dto.endDate);
    if (dto.startDate < member.startDate || (member.endDate !== null && dto.startDate > member.endDate)) {
      throw new BadRequestException('The leave must fall within the employment dates of this member of staff');
    }
    const clash = await this.leave.count({
      where: {
        schoolId: actor.schoolId,
        staffId: dto.staffId,
        status: In(['pending', 'approved']),
        startDate: LessThanOrEqual(dto.endDate),
        endDate: MoreThanOrEqual(dto.startDate),
      },
    });
    if (clash > 0) throw new ConflictException('This overlaps leave that is already pending or approved for this member of staff');
    const row = await this.leave.save(
      this.leave.create({
        schoolId: actor.schoolId,
        staffId: dto.staffId,
        type: dto.type,
        startDate: dto.startDate,
        endDate: dto.endDate,
        days,
        status: 'pending',
        requestedByUserId: actor.userId,
      }),
    );
    await this.audit.record(actor, { action: 'create', table: 'leave_requests', recordId: row.id, newValue: { staffId: dto.staffId, type: dto.type, days } });
    return row;
  }

  // Approving and declining need hr.approve (head teacher and DOS only). A decided request does not change again.
  async decideLeave(actor: Actor, id: string, decision: 'approved' | 'declined'): Promise<LeaveRequest> {
    requirePermission(actor, Perm.hr.approve);
    return this.leave.manager.transaction(async (m) => {
      const repo = m.getRepository(LeaveRequest);
      // The row is locked, so two approvals at once cannot both succeed.
      const row = await repo.findOne({ where: { id, schoolId: actor.schoolId }, lock: { mode: 'pessimistic_write' } });
      if (!row) throw new NotFoundException('Leave request not found');
      if (row.status !== 'pending') throw new ConflictException(`This request is ${row.status}`);
      if (decision === 'approved') {
        const clash = await repo.count({
          where: {
            schoolId: actor.schoolId,
            staffId: row.staffId,
            status: 'approved',
            startDate: LessThanOrEqual(row.endDate),
            endDate: MoreThanOrEqual(row.startDate),
          },
        });
        if (clash > 0) throw new ConflictException('This overlaps leave already approved for this member of staff');
      }
      row.status = decision;
      row.decidedByUserId = actor.userId;
      row.decidedAt = new Date();
      const saved = await repo.save(row);
      await this.audit.record(
        actor,
        { action: decision === 'approved' ? 'approve' : 'reject', table: 'leave_requests', recordId: id, oldValue: { status: 'pending' }, newValue: { status: decision } },
        m,
      );
      return saved;
    });
  }

  // Share = a note to other roles through the messaging module (same meaning as everywhere else in the app).
  // No SMS or email is sent. hr.share is checked by the messaging service.
  shareNote(actor: Actor, dto: HrShareDto) {
    return this.messaging.share(actor, { page: 'hr', recordId: dto.recordId, toRoles: dto.toRoles, title: dto.title, body: dto.body });
  }

  // The staff list as a PDF. Personal identifiers (NSSF, TIN) are left off the printed list.
  async staffListPdf(actor: Actor): Promise<Buffer> {
    requirePermission(actor, Perm.hr.print);
    const rows = await this.staff.find({ where: { schoolId: actor.schoolId }, order: { fullName: 'ASC' } });
    const { name } = await this.school.getSchool(actor.schoolId);
    await this.audit.record(actor, { action: 'read', table: 'staff_members', recordId: null, newValue: { print: 'staff-list', rows: rows.length } });
    const cols = [
      { label: 'Staff no', width: 62, value: (r: StaffMember) => r.staffNo },
      { label: 'Name', width: 120, value: (r: StaffMember) => r.fullName },
      { label: 'Department', width: 85, value: (r: StaffMember) => r.department },
      { label: 'Post', width: 105, value: (r: StaffMember) => r.post },
      { label: 'Type', width: 55, value: (r: StaffMember) => r.employmentType.replace('_', ' ') },
      { label: 'Started', width: 34, value: (r: StaffMember) => r.startDate },
      { label: 'Ended', width: 34, value: (r: StaffMember) => r.endDate ?? '' },
    ];
    return renderPdf((doc) => {
      doc.fontSize(14).font('Helvetica-Bold').text(name, { align: 'center' });
      doc.fontSize(11).text('Staff list', { align: 'center' });
      doc.moveDown();
      let y = doc.y;
      const row = (values: string[], bold: boolean) => {
        doc.font(bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(8);
        let x = 50;
        cols.forEach((c, i) => {
          doc.text(values[i], x, y, { width: c.width - 4, lineBreak: false, ellipsis: true });
          x += c.width;
        });
        y += 16;
      };
      row(cols.map((c) => c.label), true);
      for (const r of rows) {
        if (y > 760) {
          doc.addPage();
          y = 50;
          row(cols.map((c) => c.label), true);
        }
        row(cols.map((c) => c.value(r)), false);
      }
      if (rows.length === 0) doc.font('Helvetica').fontSize(10).text('No staff records yet.', 50, y + 8);
    });
  }

  // Save as CSV. Needs hr.save. The full record is exported, NSSF and TIN included, so the export is logged.
  async staffCsv(actor: Actor): Promise<string> {
    requirePermission(actor, Perm.hr.save);
    const rows = await this.staff.find({ where: { schoolId: actor.schoolId }, order: { fullName: 'ASC' } });
    const header = ['staff_no', 'full_name', 'department', 'post', 'employment_type', 'start_date', 'end_date', 'nssf_no', 'tin', 'login_linked'];
    const lines = rows.map((r) =>
      [r.staffNo, r.fullName, r.department, r.post, r.employmentType, r.startDate, r.endDate, r.nssfNo, r.tin, r.userId ? 'yes' : 'no'].map(csvCell).join(','),
    );
    await this.audit.record(actor, { action: 'generate', table: 'staff_members', recordId: null, newValue: { export: 'csv', rows: rows.length } });
    return [header.join(','), ...lines].join('\n');
  }

  async findStaff(schoolId: string, id: string): Promise<StaffMember> {
    const row = await this.staff.findOne({ where: { id, schoolId } });
    if (!row) throw new NotFoundException('Staff member not found');
    return row;
  }

  // Employment dates: a start date is needed, and an end date cannot come before it.
  private checkEmploymentDates(startDate: string, endDate: string | null): void {
    const start = parseIsoDate(startDate, 'Start date').getTime();
    if (endDate) {
      const end = parseIsoDate(endDate, 'End date').getTime();
      if (end < start) throw new BadRequestException('The end date is before the start date');
    }
  }

  // A staff record can link to a login account of the same school only, and to one staff record at a time.
  private async checkLinkableUser(schoolId: string, userId: string | null, exceptStaffId?: string): Promise<void> {
    if (!userId) return;
    const user = await this.users.findOne({ where: { id: userId, schoolId } });
    if (!user) throw new BadRequestException('That login account is not in this school');
    const other = await this.staff.findOne({ where: { schoolId, userId } });
    if (other && other.id !== exceptStaffId) throw new ConflictException('That login account is already linked to another staff record');
  }
}
