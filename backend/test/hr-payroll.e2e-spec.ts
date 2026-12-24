import 'reflect-metadata';
import { randomBytes } from 'crypto';
import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { createApp } from '../src/main';
import { config } from '../src/config';
import { UsersService } from '../src/modules/users/users.service';
import { User } from '../src/modules/users/user.entities';
import { School } from '../src/modules/school/school.entities';
import { RoleGrant } from '../src/common/access/role-grant.entity';
import { Actor } from '../src/common/decorators';
import { permissionsForRoles, resolveTable } from '../src/common/permissions';

// Runs against the database named by TEST_DB_NAME (forced in setup-env.ts). The schema is rebuilt on every run.
// The accounts here are made for this run with random passwords. The demo seed is not used.

let app: INestApplication;
let ds: DataSource;
const T: Record<string, string> = {}; // bearer tokens by account key
const U: Record<string, string> = {}; // user ids by account key
const SCHOOL: Record<string, string> = {}; // school ids: a = school A, b = school B
const PW: Record<string, string> = {}; // passwords made for this run, kept in memory only
const S: Record<string, string> = {}; // staff ids in school A
let otherStaffId: string; // staff id in school B
let leaveId: string;
let runId: string; // payroll run for 2026-12, school A
let lineIds: Record<string, string> = {}; // payroll line id by staff key, for run 2026-12
let draftRunId: string; // payroll run for 2027-01, still a draft
let headRunId: string; // payroll run for 2027-02, prepared by the head teacher

const api = () => request(app.getHttpServer());
const as = (who: string) => ({ authorization: `Bearer ${T[who]}` });
const binary = (res: any, cb: (e: Error | null, body: Buffer) => void) => {
  const chunks: Buffer[] = [];
  res.on('data', (c: Buffer) => chunks.push(c));
  res.on('end', () => cb(null, Buffer.concat(chunks)));
};

const PEOPLE: Record<string, Record<string, unknown>> = {
  grace: { fullName: 'Achieng Grace', department: 'Sciences', post: 'Chemistry teacher', employmentType: 'permanent', startDate: '2020-01-15', nssfNo: 'CM1234567', tin: '1000234567' },
  peter: { fullName: 'Okello Peter', department: 'Sciences', post: 'Physics teacher', employmentType: 'contract', startDate: '2026-12-10' },
  ruth: { fullName: 'Namukasa Ruth', department: 'Library', post: 'Librarian', employmentType: 'part_time', startDate: '2024-02-01' },
  old: { fullName: 'Mugisha Old', department: 'Games', post: 'Coach', employmentType: 'temporary', startDate: '2018-02-01', endDate: '2026-06-30' },
  future: { fullName: 'Future Hire', department: 'Music', post: 'Music teacher', employmentType: 'permanent', startDate: '2027-01-04' },
};

// Makes an account in a school with one role. The password is random and never printed.
async function makeUser(key: string, schoolId: string, role: string) {
  const password = randomBytes(18).toString('base64url');
  const email = `${key}@xule-e2e.example`;
  const actor: Actor = {
    userId: null as unknown as string,
    schoolId,
    name: 'test setup',
    roles: ['head_teacher'],
    permissions: [...permissionsForRoles(resolveTable([]), ['head_teacher'])],
    ip: null,
  };
  await app.get(UsersService).create(actor, { email, fullName: `Test ${key}`, password, roles: [role] });
  // A new account starts with a temporary password. These accounts are ready to use, as an established user would be.
  await ds.getRepository(User).update({ email }, { mustChangePassword: false });
  U[key] = (await ds.getRepository(User).findOneOrFail({ where: { email } })).id;
  PW[key] = password;
  await signIn(key);
}

// Signs the account in again, so the token carries the permissions as they are now.
async function signIn(key: string) {
  T[key] = (await api().post('/api/auth/login').send({ email: `${key}@xule-e2e.example`, password: PW[key] })).body.token;
  expect(T[key]).toBeTruthy();
}

beforeAll(async () => {
  // Rebuild the schema from scratch. TypeORM re-creates the tables when the app starts.
  const reset = new DataSource({ type: 'postgres', ...config.db, entities: [] });
  await reset.initialize();
  await reset.query('DROP SCHEMA IF EXISTS public CASCADE; CREATE SCHEMA public;');
  await reset.destroy();

  app = await createApp();
  await app.init();
  ds = app.get(DataSource);

  const schools = ds.getRepository(School);
  const a = await schools.save(schools.create({ name: 'Hub School A', emisNumber: null, settings: {} }));
  const b = await schools.save(schools.create({ name: 'Hub School B', emisNumber: null, settings: {} }));
  SCHOOL.a = a.id;
  SCHOOL.b = b.id;

  await makeUser('heada', SCHOOL.a, 'head_teacher');
  await makeUser('dosa', SCHOOL.a, 'dos');
  await makeUser('bursara', SCHOOL.a, 'bursar');
  await makeUser('teachera', SCHOOL.a, 'teacher');
  await makeUser('headb', SCHOOL.b, 'head_teacher');
  await makeUser('bursarb', SCHOOL.b, 'bursar');

  for (const [key, body] of Object.entries(PEOPLE)) {
    S[key] = (await api().post('/api/hr/staff').set(as('heada')).send(body).expect(201)).body.id;
  }
  otherStaffId = (await api().post('/api/hr/staff').set(as('headb')).send({ fullName: 'Other School Person', department: 'Admin', post: 'Clerk', employmentType: 'permanent', startDate: '2019-03-01' }).expect(201)).body.id;
}, 180000);

afterAll(async () => {
  await app.close();
});

describe('HR: staff records', () => {
  it('makes a staff number when the school gives none', async () => {
    const row = (await api().get(`/api/hr/staff/${S.grace}`).set(as('heada')).expect(200)).body;
    expect(row.staffNo).toMatch(/^STF\/2020\/001$/);
    expect(row.fullName).toBe('Achieng Grace');
  });

  it('refuses a date that does not exist', async () => {
    await api().post('/api/hr/staff').set(as('heada')).send({ ...PEOPLE.ruth, fullName: 'Date Test', startDate: '2026-02-30' }).expect(400);
  });

  it('refuses an employment type outside the list', async () => {
    await api().post('/api/hr/staff').set(as('heada')).send({ ...PEOPLE.ruth, fullName: 'Type Test', employmentType: 'casual' }).expect(400);
  });

  it('refuses a duplicate staff number with 409', async () => {
    await api().post('/api/hr/staff').set(as('heada')).send({ ...PEOPLE.ruth, fullName: 'Dup One', staffNo: 'DUP-1' }).expect(201);
    await api().post('/api/hr/staff').set(as('heada')).send({ ...PEOPLE.ruth, fullName: 'Dup Two', staffNo: 'DUP-1' }).expect(409);
  });

  it('a teacher cannot see, add or change staff records', async () => {
    await api().get('/api/hr/staff').set(as('teachera')).expect(403);
    await api().get(`/api/hr/staff/${S.grace}`).set(as('teachera')).expect(403);
    await api().post('/api/hr/staff').set(as('teachera')).send(PEOPLE.ruth).expect(403);
    await api().patch(`/api/hr/staff/${S.grace}`).set(as('teachera')).send({ post: 'Changed' }).expect(403);
  });

  it('the bursar can read staff but cannot add or change them', async () => {
    const list = (await api().get('/api/hr/staff').set(as('bursara')).expect(200)).body;
    expect(list.length).toBeGreaterThanOrEqual(5);
    await api().post('/api/hr/staff').set(as('bursara')).send({ ...PEOPLE.ruth, fullName: 'Bursar Add' }).expect(403);
    await api().patch(`/api/hr/staff/${S.grace}`).set(as('bursara')).send({ post: 'Changed' }).expect(403);
  });

  it('lists only employed staff when asked for active ones', async () => {
    const active = (await api().get('/api/hr/staff?status=active').set(as('heada')).expect(200)).body;
    expect(active.map((r: any) => r.id)).not.toContain(S.old);
    const ended = (await api().get('/api/hr/staff?status=ended').set(as('heada')).expect(200)).body;
    expect(ended.map((r: any) => r.id)).toContain(S.old);
  });

  it('refuses an end date before the start date', async () => {
    await api().patch(`/api/hr/staff/${S.peter}`).set(as('heada')).send({ endDate: '2026-01-01' }).expect(400);
  });

  it('refuses a login account from another school', async () => {
    await api().patch(`/api/hr/staff/${S.peter}`).set(as('heada')).send({ userId: U.headb }).expect(400);
  });

  it('changes a staff member and keeps NSSF and TIN out of the audit log', async () => {
    await api().patch(`/api/hr/staff/${S.grace}`).set(as('heada')).send({ nssfNo: 'CM9999999', department: 'Science' }).expect(200);
    const row = (await api().get(`/api/hr/staff/${S.grace}`).set(as('heada')).expect(200)).body;
    expect(row.nssfNo).toBe('CM9999999');
    expect(row.department).toBe('Science');
    const audit = await ds.query(`SELECT action, old_value, new_value FROM audit_logs WHERE table_name = 'staff_members' AND record_id = $1 AND action = 'update'`, [S.grace]);
    expect(audit.length).toBeGreaterThanOrEqual(1);
    expect(audit[0].new_value.nssfNo).toBe('[redacted]');
    const leaks = await ds.query(`SELECT count(*)::int AS n FROM audit_logs WHERE old_value::text LIKE '%CM1234567%' OR new_value::text LIKE '%CM9999999%'`);
    expect(leaks[0].n).toBe(0);
  });

  it('logs a read of one staff record', async () => {
    const rows = await ds.query(`SELECT count(*)::int AS n FROM audit_logs WHERE action = 'read' AND table_name = 'staff_members' AND record_id = $1`, [S.grace]);
    expect(rows[0].n).toBeGreaterThanOrEqual(1);
  });
});

describe('HR: leave', () => {
  it('requests leave and works out the days', async () => {
    const res = await api()
      .post('/api/hr/leave')
      .set(as('heada'))
      .send({ staffId: S.grace, type: 'annual', startDate: '2026-12-01', endDate: '2026-12-10' })
      .expect(201);
    expect(res.body.days).toBe(10);
    expect(res.body.status).toBe('pending');
    leaveId = res.body.id;
  });

  it('refuses leave that falls before the employment starts', async () => {
    await api().post('/api/hr/leave').set(as('heada')).send({ staffId: S.peter, type: 'annual', startDate: '2026-12-01', endDate: '2026-12-05' }).expect(400);
  });

  it('refuses leave that overlaps a request already pending', async () => {
    await api().post('/api/hr/leave').set(as('heada')).send({ staffId: S.grace, type: 'study', startDate: '2026-12-05', endDate: '2026-12-08' }).expect(409);
  });

  it('the bursar cannot approve leave', async () => {
    const res = await api().post(`/api/hr/leave/${leaveId}/approve`).set(as('bursara')).expect(403);
    expect(res.body.message).toContain('Missing permission: hr.approve');
  });

  it('an override that gives the bursar leave approval is still refused', async () => {
    await ds.getRepository(RoleGrant).save(ds.getRepository(RoleGrant).create({ schoolId: SCHOOL.a, roleCode: 'bursar', permission: 'hr.approve', granted: true }));
    await signIn('bursara');
    const res = await api().post(`/api/hr/leave/${leaveId}/approve`).set(as('bursara')).expect(403);
    expect(res.body.message).toContain('Missing permission: hr.approve');
  });

  it('the access screen refuses to give leave approval to the bursar', async () => {
    await api()
      .put('/api/access/grants')
      .set(as('heada'))
      .send({ changes: [{ roleCode: 'bursar', permission: 'hr.approve', granted: true }] })
      .expect(400);
  });

  it('the head teacher approves leave, and a decided request cannot be decided again', async () => {
    const res = await api().post(`/api/hr/leave/${leaveId}/approve`).set(as('heada')).expect(201);
    expect(res.body.status).toBe('approved');
    expect(res.body.decidedByUserId).toBe(U.heada);
    await api().post(`/api/hr/leave/${leaveId}/decline`).set(as('heada')).expect(409);
    const audit = await ds.query(`SELECT count(*)::int AS n FROM audit_logs WHERE action = 'approve' AND table_name = 'leave_requests' AND record_id = $1`, [leaveId]);
    expect(audit[0].n).toBe(1);
  });

  it('a teacher cannot request leave', async () => {
    await api().post('/api/hr/leave').set(as('teachera')).send({ staffId: S.grace, type: 'annual', startDate: '2027-03-01', endDate: '2027-03-02' }).expect(403);
  });
});

describe('HR: share, print and export', () => {
  it('the bursar can share a note to the head teacher', async () => {
    await api().post('/api/hr/shares').set(as('bursara')).send({ toRoles: ['head_teacher'], title: 'Staff note', body: 'Two staff records need a check.' }).expect(201);
  });

  it('a teacher cannot share an HR note', async () => {
    await api().post('/api/hr/shares').set(as('teachera')).send({ toRoles: ['head_teacher'], title: 'Staff note', body: 'Nope' }).expect(403);
  });

  it('prints the staff list as a PDF', async () => {
    const res = await api().get('/api/hr/staff/print').set(as('heada')).buffer(true).parse(binary as any).expect(200);
    expect(res.headers['content-type']).toContain('application/pdf');
    expect((res.body as Buffer).subarray(0, 4).toString()).toBe('%PDF');
    await api().get('/api/hr/staff/print').set(as('teachera')).expect(403);
  });

  it('exports the staff CSV only with the save permission', async () => {
    const res = await api().get('/api/hr/staff/export.csv').set(as('heada')).expect(200);
    expect(res.headers['content-type']).toContain('text/csv');
    expect(res.text.split('\n')[0]).toContain('staff_no');
    await api().get('/api/hr/staff/export.csv').set(as('bursara')).expect(403);
    await api().get('/api/hr/staff/export.csv').set(as('dosa')).expect(403);
  });
});

describe('HR: another school', () => {
  it('shows another school no staff and no leave', async () => {
    expect((await api().get('/api/hr/staff').set(as('headb')).expect(200)).body).toHaveLength(1);
    const leave = (await api().get('/api/hr/leave').set(as('headb')).expect(200)).body;
    expect(leave).toEqual([]);
  });

  it('returns 404 for another school\u2019s staff record, for changes and for leave', async () => {
    await api().get(`/api/hr/staff/${S.grace}`).set(as('headb')).expect(404);
    await api().patch(`/api/hr/staff/${S.grace}`).set(as('headb')).send({ post: 'Hijacked' }).expect(404);
    await api().post('/api/hr/leave').set(as('headb')).send({ staffId: S.grace, type: 'annual', startDate: '2027-02-01', endDate: '2027-02-02' }).expect(404);
    await api().post(`/api/hr/leave/${leaveId}/approve`).set(as('headb')).expect(404);
  });

  it('refuses a malformed id before it reaches the database', async () => {
    await api().get('/api/hr/staff/not-a-uuid').set(as('heada')).expect(400);
  });
});

describe('payroll: salaries', () => {
  it('a teacher cannot see or set salaries', async () => {
    await api().get('/api/payroll/salaries').set(as('teachera')).expect(403);
    await api().put(`/api/payroll/salaries/${S.grace}`).set(as('teachera')).send({ basicPay: 1000 }).expect(403);
  });

  it('the bursar sets salaries, and the figures are kept as whole shillings', async () => {
    const res = await api()
      .put(`/api/payroll/salaries/${S.grace}`)
      .set(as('bursara'))
      .send({ basicPay: 400000, allowances: [{ name: 'Housing', amount: 50000 }], localServiceTax: 0 })
      .expect(200);
    expect(res.body.salary.basicPay).toBe(400000);
    await api().put(`/api/payroll/salaries/${S.peter}`).set(as('bursara')).send({ basicPay: 300000, localServiceTax: 5000 }).expect(200);
    await api().put(`/api/payroll/salaries/${S.old}`).set(as('bursara')).send({ basicPay: 900000 }).expect(200);
    await api().put(`/api/payroll/salaries/${S.future}`).set(as('bursara')).send({ basicPay: 800000 }).expect(200);
  });

  it('refuses a fraction of a shilling and a negative amount', async () => {
    await api().put(`/api/payroll/salaries/${S.grace}`).set(as('bursara')).send({ basicPay: 1000.5 }).expect(400);
    await api().put(`/api/payroll/salaries/${S.grace}`).set(as('bursara')).send({ basicPay: -5 }).expect(400);
  });

  it('refuses pay and allowances above the monthly limit', async () => {
    await api().put(`/api/payroll/salaries/${S.grace}`).set(as('bursara')).send({ basicPay: 49_000_000, allowances: [{ name: 'Big', amount: 2_000_000 }] }).expect(400);
  });

  it('refuses another school\u2019s staff member', async () => {
    await api().put(`/api/payroll/salaries/${S.grace}`).set(as('bursarb')).send({ basicPay: 1 }).expect(404);
    await api().get(`/api/payroll/salaries/${S.grace}`).set(as('bursarb')).expect(404);
  });

  it('lists every staff member with the salary where one is set', async () => {
    const list = (await api().get('/api/payroll/salaries').set(as('bursara')).expect(200)).body;
    const byId = new Map(list.map((r: any) => [r.staffId, r]));
    expect((byId.get(S.grace) as any).salary.basicPay).toBe(400000);
    expect((byId.get(S.ruth) as any).salary).toBeNull();
    await api().get('/api/payroll/salaries').set(as('dosa')).expect(403);
  });

  it('writes an audit row for a salary change without the amounts', async () => {
    const rows = await ds.query(`SELECT new_value FROM audit_logs WHERE table_name = 'salary_structures' AND action IN ('create', 'update')`);
    expect(rows.length).toBeGreaterThanOrEqual(4);
    for (const r of rows) expect(r.new_value.amounts).toBe('[redacted]');
    const text = await ds.query(`SELECT count(*)::int AS n FROM audit_logs WHERE table_name = 'salary_structures' AND new_value::text LIKE '%400000%'`);
    expect(text[0].n).toBe(0);
  });
});

describe('payroll: runs', () => {
  it('a teacher or DOS cannot prepare a run', async () => {
    await api().post('/api/payroll/runs').set(as('teachera')).send({ period: '2026-12' }).expect(403);
    await api().post('/api/payroll/runs').set(as('dosa')).send({ period: '2026-12' }).expect(403);
  });

  it('refuses a period that is not a month', async () => {
    await api().post('/api/payroll/runs').set(as('bursara')).send({ period: '2026-13' }).expect(400);
  });

  it('the bursar prepares a draft run with only the staff who have a salary', async () => {
    const res = await api().post('/api/payroll/runs').set(as('bursara')).send({ period: '2026-12' }).expect(201);
    runId = res.body.run.id;
    expect(res.body.run.status).toBe('draft');
    expect(res.body.run.headcount).toBe(2);
    expect(res.body.skipped.map((s: any) => s.staffNo)).toEqual(expect.arrayContaining([expect.stringMatching(/^STF\/2024\//)]));
    expect(res.body.run.grossTotal).toBe(750000);
    expect(res.body.run.nssfEmployeeTotal).toBe(37500);
    expect(res.body.run.nssfEmployerTotal).toBe(75000);
    expect(res.body.run.payeTotal).toBe(35250);
    expect(res.body.run.localServiceTaxTotal).toBe(5000);
    expect(res.body.run.netTotal).toBe(672250);
  });

  it('refuses a second run for the same month with 409', async () => {
    await api().post('/api/payroll/runs').set(as('bursara')).send({ period: '2026-12' }).expect(409);
  });

  it('works out each payslip with the rules in payroll.calc.ts', async () => {
    const run = (await api().get(`/api/payroll/runs/${runId}`).set(as('bursara')).expect(200)).body;
    expect(run.lines).toHaveLength(2);
    const grace = run.lines.find((l: any) => l.staffId === S.grace);
    lineIds.grace = grace.id;
    expect(grace).toMatchObject({ basicPay: 400000, gross: 450000, nssfEmployee: 22500, nssfEmployer: 45000, taxableIncome: 427500, paye: 30250, netPay: 397250 });
    const peter = run.lines.find((l: any) => l.staffId === S.peter);
    lineIds.peter = peter.id;
    expect(peter).toMatchObject({ gross: 300000, nssfEmployee: 15000, paye: 5000, localServiceTax: 5000, netPay: 275000 });
  });

  it('a salary change does not reach an existing draft until it is recalculated', async () => {
    await api().put(`/api/payroll/salaries/${S.grace}`).set(as('bursara')).send({ basicPay: 500000, allowances: [{ name: 'Housing', amount: 50000 }] }).expect(200);
    let run = (await api().get(`/api/payroll/runs/${runId}`).set(as('bursara')).expect(200)).body;
    expect(run.lines.find((l: any) => l.staffId === S.grace).gross).toBe(450000);
    const res = await api().post(`/api/payroll/runs/${runId}/recalculate`).set(as('bursara')).expect(201);
    expect(res.body.run.grossTotal).toBe(750000 + 100000);
    run = (await api().get(`/api/payroll/runs/${runId}`).set(as('bursara')).expect(200)).body;
    expect(run.lines.find((l: any) => l.staffId === S.grace).gross).toBe(550000);
    await api().put(`/api/payroll/salaries/${S.grace}`).set(as('bursara')).send({ basicPay: 400000, allowances: [{ name: 'Housing', amount: 50000 }] }).expect(200);
    await api().post(`/api/payroll/runs/${runId}/recalculate`).set(as('bursara')).expect(201);
    run = (await api().get(`/api/payroll/runs/${runId}`).set(as('bursara')).expect(200)).body;
    expect(run.netTotal).toBe(672250);
  });

  it('a second draft run for January 2027 picks up the new hire and skips the leaver', async () => {
    const res = await api().post('/api/payroll/runs').set(as('bursara')).send({ period: '2027-01' }).expect(201);
    draftRunId = res.body.run.id;
    expect(res.body.run.headcount).toBe(3);
    const names = (await api().get(`/api/payroll/runs/${draftRunId}`).set(as('bursara')).expect(200)).body.lines.map((l: any) => l.staffId);
    expect(names).toContain(S.future);
    expect(names).not.toContain(S.old);
  });

  it('a draft run cannot be paid, and it can still be recalculated', async () => {
    await api().post(`/api/payroll/runs/${draftRunId}/pay`).set(as('bursara')).send({ paidReference: 'EFT-000' }).expect(409);
    await api().post(`/api/payroll/runs/${draftRunId}/recalculate`).set(as('bursara')).expect(201);
  });

  it('the head teacher prepares a run of their own, and cannot approve it', async () => {
    const res = await api().post('/api/payroll/runs').set(as('heada')).send({ period: '2027-02' }).expect(201);
    headRunId = res.body.run.id;
    const refused = await api().post(`/api/payroll/runs/${headRunId}/approve`).set(as('heada')).expect(403);
    expect(refused.body.message).toContain('cannot approve');
  });

  it('the bursar and DOS cannot approve a run', async () => {
    await api().post(`/api/payroll/runs/${runId}/approve`).set(as('bursara')).expect(403);
    await api().post(`/api/payroll/runs/${runId}/approve`).set(as('dosa')).expect(403);
  });

  it('an override that gives the bursar approval is still refused', async () => {
    await ds.getRepository(RoleGrant).save(ds.getRepository(RoleGrant).create({ schoolId: SCHOOL.a, roleCode: 'bursar', permission: 'payroll.approve', granted: true }));
    await signIn('bursara');
    const res = await api().post(`/api/payroll/runs/${runId}/approve`).set(as('bursara')).expect(403);
    expect(res.body.message).toContain('Missing permission: payroll.approve');
    await api()
      .put('/api/access/grants')
      .set(as('heada'))
      .send({ changes: [{ roleCode: 'bursar', permission: 'payroll.approve', granted: true }] })
      .expect(400);
  });

  it('the head teacher approves the December run, which then locks', async () => {
    const res = await api().post(`/api/payroll/runs/${runId}/approve`).set(as('heada')).expect(201);
    expect(res.body.status).toBe('approved');
    await api().post(`/api/payroll/runs/${runId}/recalculate`).set(as('bursara')).expect(409);
    await api().post(`/api/payroll/runs/${runId}/approve`).set(as('heada')).expect(409);
  });

  it('the approver cannot pay the run, and a teacher cannot pay it', async () => {
    const refused = await api().post(`/api/payroll/runs/${runId}/pay`).set(as('heada')).send({ paidReference: 'EFT-2026-12' }).expect(403);
    expect(refused.body.message).toContain('cannot pay');
    await api().post(`/api/payroll/runs/${runId}/pay`).set(as('teachera')).send({ paidReference: 'EFT-2026-12' }).expect(403);
  });

  it('the bursar pays the approved run with a reference, and it cannot be paid twice', async () => {
    await api().post(`/api/payroll/runs/${runId}/pay`).set(as('bursara')).send({}).expect(400);
    const res = await api().post(`/api/payroll/runs/${runId}/pay`).set(as('bursara')).send({ paidReference: 'EFT-2026-12-001' }).expect(201);
    expect(res.body.status).toBe('paid');
    expect(res.body.paidByUserId).toBe(U.bursara);
    expect(res.body.paidReference).toBe('EFT-2026-12-001');
    await api().post(`/api/payroll/runs/${runId}/pay`).set(as('bursara')).send({ paidReference: 'EFT-2026-12-002' }).expect(409);
  });

  it('shares a run with the head teacher through the inbox', async () => {
    await api().post('/api/payroll/shares').set(as('bursara')).send({ recordId: runId, toRoles: ['head_teacher'], title: 'December payroll', body: 'Paid on the bank transfer.' }).expect(201);
    await api().post('/api/payroll/shares').set(as('teachera')).send({ toRoles: ['head_teacher'], title: 'Nope', body: 'Nope' }).expect(403);
  });

  it('prints the payroll register and a payslip as PDFs, and only for those with print', async () => {
    const reg = await api().get(`/api/payroll/runs/${runId}/print`).set(as('bursara')).buffer(true).parse(binary as any).expect(200);
    expect(reg.headers['content-type']).toContain('application/pdf');
    expect((reg.body as Buffer).subarray(0, 4).toString()).toBe('%PDF');
    // Recalculating a draft replaces its lines, so the current line id is read again here.
    lineIds.grace = (await api().get(`/api/payroll/runs/${runId}`).set(as('bursara')).expect(200)).body.lines.find((l: any) => l.staffId === S.grace).id;
    const slip = await api().get(`/api/payroll/runs/${runId}/payslips/${lineIds.grace}/print`).set(as('bursara')).buffer(true).parse(binary as any).expect(200);
    expect((slip.body as Buffer).subarray(0, 4).toString()).toBe('%PDF');
    await api().get(`/api/payroll/runs/${runId}/print`).set(as('teachera')).expect(403);
    await api().get(`/api/payroll/runs/${runId}/payslips/${lineIds.grace}/print`).set(as('dosa')).expect(403);
  });

  it('a payslip must belong to the run it is asked for', async () => {
    const other = (await api().get(`/api/payroll/runs/${draftRunId}`).set(as('bursara')).expect(200)).body.lines[0].id;
    await api().get(`/api/payroll/runs/${runId}/payslips/${other}/print`).set(as('bursara')).expect(404);
  });

  it('exports the run as CSV for those with save, and refuses the rest', async () => {
    const res = await api().get(`/api/payroll/runs/${runId}/export.csv`).set(as('bursara')).expect(200);
    expect(res.headers['content-type']).toContain('text/csv');
    expect(res.text.split('\n')[0]).toBe('staff_no,staff_name,basic_pay,allowances,gross,nssf_employee,paye,local_service_tax,net_pay');
    await api().get(`/api/payroll/runs/${runId}/export.csv`).set(as('dosa')).expect(403);
  });

  it('a malformed run id is refused before it reaches the database', async () => {
    await api().get('/api/payroll/runs/not-a-uuid').set(as('bursara')).expect(400);
  });

  it('the bursar and head teacher can see the run list, a teacher cannot', async () => {
    const list = (await api().get('/api/payroll/runs').set(as('bursara')).expect(200)).body;
    expect(list.map((r: any) => r.period)).toEqual(expect.arrayContaining(['2026-12', '2027-01', '2027-02']));
    await api().get('/api/payroll/runs').set(as('teachera')).expect(403);
  });
});

describe('payroll: another school', () => {
  it('shows another school no runs', async () => {
    expect((await api().get('/api/payroll/runs').set(as('bursarb')).expect(200)).body).toEqual([]);
  });

  it('returns 404 for another school\u2019s run, for changes, prints and exports', async () => {
    await api().get(`/api/payroll/runs/${runId}`).set(as('bursarb')).expect(404);
    await api().post(`/api/payroll/runs/${headRunId}/approve`).set(as('headb')).expect(404);
    await api().post(`/api/payroll/runs/${draftRunId}/recalculate`).set(as('bursarb')).expect(404);
    await api().post(`/api/payroll/runs/${draftRunId}/pay`).set(as('bursarb')).send({ paidReference: 'EFT-X' }).expect(404);
    await api().get(`/api/payroll/runs/${runId}/print`).set(as('bursarb')).expect(404);
    await api().get(`/api/payroll/runs/${runId}/export.csv`).set(as('bursarb')).expect(404);
    await api().get(`/api/payroll/runs/${runId}/payslips/${lineIds.grace}/print`).set(as('bursarb')).expect(404);
  });

  it('shows another school only its own staff in the salary list', async () => {
    const list = (await api().get('/api/payroll/salaries').set(as('bursarb')).expect(200)).body;
    expect(list.map((r: any) => r.staffId)).toEqual([otherStaffId]);
  });

  it('keeps the other school\u2019s staff out of this school', async () => {
    await api().get(`/api/hr/staff/${otherStaffId}`).set(as('heada')).expect(404);
  });
});

describe('payroll: audit trail', () => {
  it('writes an audit row for each step of the December run', async () => {
    const rows = await ds.query(`SELECT action FROM audit_logs WHERE table_name = 'payroll_runs' AND record_id = $1`, [runId]);
    const actions = rows.map((r: { action: string }) => r.action);
    expect(actions).toEqual(expect.arrayContaining(['create', 'update', 'approve', 'pay', 'read', 'generate']));
  });
});
