import 'reflect-metadata';
import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { createApp } from '../src/main';
import { config } from '../src/config';
import { seed, DEMO_PASSWORD, SIGNUP_CODE } from '../src/seed/seed';
import { UsersService } from '../src/modules/users/users.service';
import { User } from '../src/modules/users/user.entities';
import { School } from '../src/modules/school/school.entities';
import { Actor } from '../src/common/decorators';
import { permissionsForRoles, resolveTable } from '../src/common/permissions';

// Runs against the xule_test database (forced in setup-env.ts). The schema is rebuilt on every run.

let app: INestApplication;
let ds: DataSource;
let schoolId: string;
const T: Record<string, string> = {};
let S1: string;
let S3: string;
let termId: string;
let s3Learners: any[] = [];
let assessments: any[] = [];
let openAssessmentId: string;
let invoices: any[] = [];

const api = () => request(app.getHttpServer());
const as = (who: string) => ({ authorization: `Bearer ${T[who]}` });
const login = (email: string, password = DEMO_PASSWORD) => api().post('/api/auth/login').send({ email, password });

beforeAll(async () => {
  // Rebuild the schema from scratch. TypeORM re-creates the tables when the app starts.
  const reset = new DataSource({ type: 'postgres', ...config.db, entities: [] });
  await reset.initialize();
  await reset.query('DROP SCHEMA IF EXISTS public CASCADE; CREATE SCHEMA public;');
  await reset.destroy();

  app = await createApp();
  await app.init();
  ds = app.get(DataSource);

  const seeded = await seed(app);
  schoolId = seeded.schoolId!;

  const logins: Record<string, string> = {
    head: 'head@sample.test',
    dos: 'dos@sample.test',
    hod: 'hod.sciences@sample.test',
    class: 'class.s3@sample.test',
    teacher: 'teacher@sample.test',
    bursar: 'bursar@sample.test',
    registrar: 'registrar@sample.test',
    nurse: 'nurse@sample.test',
    it: 'itadmin@sample.test',
  };
  for (const [key, email] of Object.entries(logins)) {
    T[key] = (await login(email)).body.token;
  }

  const classes = (await api().get('/api/school/classes').set(as('dos'))).body;
  S1 = classes.find((c: any) => c.name === 'S.1A').id;
  S3 = classes.find((c: any) => c.name === 'S.3A').id;
  termId = (await api().get('/api/school/terms').set(as('dos'))).body.find((t: any) => t.isCurrent).id;
  s3Learners = (await api().get(`/api/learners?classId=${S3}&pageSize=200`).set(as('dos'))).body.items;
  assessments = (await api().get(`/api/assessments?classId=${S3}`).set(as('dos'))).body;
  openAssessmentId = (await api().get(`/api/assessments?classId=${S1}`).set(as('dos'))).body[0].id;
  invoices = (await api().get(`/api/fees/invoices?termId=${termId}&classId=${S3}`).set(as('bursar'))).body;
}, 180000);

afterAll(async () => {
  await app.close();
});

describe('signing in', () => {
  it('refuses a wrong password', async () => {
    await login('dos@sample.test', 'not-the-password').expect(401);
  });

  it('refuses a request with no token', async () => {
    await api().get('/api/learners').expect(401);
  });
});

describe('tenant isolation', () => {
  let otherToken: string;

  beforeAll(async () => {
    const other = await ds.getRepository(School).save(ds.getRepository(School).create({ name: 'Other School', emisNumber: null, settings: {} }));
    const actor: Actor = {
      userId: null as unknown as string,
      schoolId: other.id,
      name: 'test',
      roles: ['head_teacher'],
      permissions: [...permissionsForRoles(resolveTable([]), ['head_teacher'])],
      ip: null,
    };
    await app.get(UsersService).create(actor, { email: 'head@other.test', fullName: 'Other Head', password: DEMO_PASSWORD, roles: ['head_teacher'] });
    // Like a demo account, this one is ready to use. A real new account starts with a temporary password (tested separately).
    await ds.getRepository(User).update({ email: 'head@other.test' }, { mustChangePassword: false });
    otherToken = (await login('head@other.test')).body.token;
  });

  it('shows another school no learners, invoices or classes', async () => {
    const h = { authorization: `Bearer ${otherToken}` };
    expect((await api().get('/api/learners').set(h).expect(200)).body.total).toBe(0);
    expect((await api().get('/api/fees/invoices').set(h).expect(200)).body).toEqual([]);
    expect((await api().get('/api/school/classes').set(h).expect(200)).body).toEqual([]);
  });

  it('returns 404 for another school\u2019s learner id', async () => {
    await api().get(`/api/learners/${s3Learners[0].id}`).set({ authorization: `Bearer ${otherToken}` }).expect(404);
  });
});

describe('separation of duties', () => {
  it('a teacher cannot change marks once they are locked', async () => {
    const locked = assessments.find((a) => a.status === 'locked');
    await api().put(`/api/assessments/${locked.id}/marks`).set(as('teacher')).send({ entries: [{ learnerId: s3Learners[0].id, score: 10 }] }).expect(409);
  });

  it('the bursar cannot enter marks', async () => {
    await api().put(`/api/assessments/${openAssessmentId}/marks`).set(as('bursar')).send({ entries: [{ learnerId: s3Learners[0].id, score: 10 }] }).expect(403);
  });

  it('a teacher cannot record a payment', async () => {
    await api().post('/api/fees/payments').set(as('teacher')).send({ invoiceId: invoices[0].id, amount: 1000, method: 'cash' }).expect(403);
  });

  it('the HOD cannot reopen marks', async () => {
    const locked = assessments.find((a) => a.status === 'locked');
    await api().post(`/api/assessments/${locked.id}/reopen`).set(as('hod')).send({ reason: 'Trying to reopen' }).expect(403);
  });

  it('a reopen needs a reason', async () => {
    const locked = assessments.find((a) => a.status === 'locked');
    await api().post(`/api/assessments/${locked.id}/reopen`).set(as('dos')).send({}).expect(400);
  });

  it('after a logged DOS reopen, the cycle runs again: teacher edits, HOD moderates, DOS locks', async () => {
    const a = assessments.find((x) => x.status === 'locked');
    await api().post(`/api/assessments/${a.id}/reopen`).set(as('dos')).send({ reason: 'Correction after review' }).expect(201);
    await api().put(`/api/assessments/${a.id}/marks`).set(as('teacher')).send({ entries: [{ learnerId: s3Learners[1].id, score: 33 }] }).expect(200);
    await api().post(`/api/assessments/${a.id}/moderate`).set(as('hod')).expect(201);
    await api().post(`/api/assessments/${a.id}/lock`).set(as('dos')).expect(201);
    const reopenRows = await ds.query(`SELECT count(*)::int AS n FROM audit_logs WHERE action = 'reopen' AND record_id = $1`, [a.id]);
    expect(reopenRows[0].n).toBeGreaterThanOrEqual(1);
  });
});

describe('payments are idempotent', () => {
  it('a bank slip needs its reference', async () => {
    await api().post('/api/fees/payments').set(as('bursar')).send({ invoiceId: invoices[20].id, amount: 1000, method: 'bank_slip' }).expect(400);
  });

  it('a repeated mobile money reference is recorded once', async () => {
    const inv = invoices[20];
    const before = (await api().get(`/api/fees/invoices/${inv.id}`).set(as('bursar'))).body.amountPaid;
    const body = { invoiceId: inv.id, amount: 1000, method: 'mtn_momo', reference: 'E2E-REF-1' };
    const first = await api().post('/api/fees/payments').set(as('bursar')).send(body).expect(201);
    const second = await api().post('/api/fees/payments').set(as('bursar')).send(body).expect(201);
    expect(second.body.id).toBe(first.body.id);
    const after = (await api().get(`/api/fees/invoices/${inv.id}`).set(as('bursar'))).body.amountPaid;
    expect(after).toBe(before + 1000);
  });

  it('refuses a payment above the balance', async () => {
    const inv = invoices[21];
    await api().post('/api/fees/payments').set(as('bursar')).send({ invoiceId: inv.id, amount: inv.amountDue * 10, method: 'cash' }).expect(400);
  });
});

describe('mobile money callback', () => {
  const callbackBody = (over: Record<string, unknown>) => ({
    schoolId,
    account: invoices[22].admissionNo,
    amount: 2000,
    transactionId: 'E2E-CB-1',
    status: 'SUCCESS',
    ...over,
  });

  it('refuses a wrong callback secret', async () => {
    await api().post('/api/fees/callbacks/mtn_momo').set('x-callback-secret', 'wrong').send(callbackBody({})).expect(401);
  });

  it('records a successful payment once, even when the provider repeats it', async () => {
    const before = (await api().get(`/api/fees/invoices/${invoices[22].id}`).set(as('bursar'))).body.amountPaid;
    const h = { 'x-callback-secret': config.callbackSecret };
    const first = await api().post('/api/fees/callbacks/mtn_momo').set(h).send(callbackBody({})).expect(201);
    expect(first.body.status).toBe('recorded');
    const second = await api().post('/api/fees/callbacks/mtn_momo').set(h).send(callbackBody({})).expect(201);
    expect(second.body.status).toBe('duplicate');
    const after = (await api().get(`/api/fees/invoices/${invoices[22].id}`).set(as('bursar'))).body.amountPaid;
    expect(after).toBe(before + 2000);
  });

  it('an unknown account is kept as unmatched and posts nothing', async () => {
    const r = await api().post('/api/fees/callbacks/airtel_money').set('x-callback-secret', config.callbackSecret).send(callbackBody({ account: 'ADM 1999/999', transactionId: 'E2E-CB-X' })).expect(201);
    expect(r.body.status).toBe('unmatched');
  });

  it('a failed transaction is ignored', async () => {
    const r = await api().post('/api/fees/callbacks/mtn_momo').set('x-callback-secret', config.callbackSecret).send(callbackBody({ status: 'FAILED', transactionId: 'E2E-CB-F' })).expect(201);
    expect(r.body.status).toBe('ignored');
  });
});

describe('audit log is append-only', () => {
  it('the database refuses to update an audit row', async () => {
    await expect(ds.query(`UPDATE audit_logs SET action = 'tampered' WHERE id = (SELECT max(id) FROM audit_logs)`)).rejects.toThrow(/append-only/);
  });

  it('the database refuses to delete audit rows', async () => {
    await expect(ds.query(`DELETE FROM audit_logs`)).rejects.toThrow(/append-only/);
  });

  it('the IT admin can read the log, the DOS cannot', async () => {
    await api().get('/api/audit').set(as('it')).expect(200);
    await api().get('/api/audit').set(as('dos')).expect(403);
  });
});

describe('absence alerts go out once per streak', () => {
  it('the two-day absence sends one alert, and a third day does not send another', async () => {
    const [{ learner_id: learnerId }] = await ds.query(
      `SELECT learner_id FROM attendance_records WHERE on_date = '2026-12-16' AND status = 'absent' LIMIT 1`,
    );
    const countAlerts = async () =>
      (await ds.query(`SELECT count(*)::int AS n FROM messages WHERE reference LIKE $1`, [`absence-alert:${learnerId}:%`]))[0].n;
    expect(await countAlerts()).toBe(1);

    await api().put('/api/attendance/register').set(as('class')).send({ classId: S3, date: '2026-12-18', entries: [{ learnerId, status: 'absent' }] }).expect(200);
    expect(await countAlerts()).toBe(1);
  });

  it('a single absent day sends nothing', async () => {
    const [row] = await ds.query(
      `SELECT learner_id FROM attendance_records WHERE on_date = '2026-12-18' AND status = 'absent' AND learner_id NOT IN (SELECT learner_id FROM attendance_records WHERE on_date IN ('2026-12-16','2026-12-17') AND status = 'absent') LIMIT 1`,
    );
    const n = (await ds.query(`SELECT count(*)::int AS n FROM messages WHERE reference LIKE $1`, [`absence-alert:${row.learner_id}:%`]))[0].n;
    expect(n).toBe(0);
  });

  it('a class teacher cannot mark a class they do not teach', async () => {
    await api().put('/api/attendance/register').set(as('class')).send({ classId: S1, date: '2026-12-19', entries: [{ learnerId: s3Learners[0].id, status: 'present' }] }).expect(403);
  });
});

describe('offline sync', () => {
  const clientId = 'e2e-batch-0001-aaaa';
  const item = (over: Record<string, unknown> = {}) => ({
    clientId,
    kind: 'attendance',
    payload: { classId: S3, date: '2026-12-19', entries: [{ learnerId: s3Learners[5].id, status: 'late' }] },
    ...over,
  });

  it('applies a device batch', async () => {
    const r = await api().post('/api/sync/batch').set(as('teacher')).send({ items: [item()] }).expect(201);
    expect(r.body[0]).toMatchObject({ status: 'applied', applied: 1, duplicate: false });
  });

  it('a retried batch returns the stored result and changes nothing', async () => {
    const r = await api().post('/api/sync/batch').set(as('teacher')).send({ items: [item()] }).expect(201);
    expect(r.body[0].duplicate).toBe(true);
    expect(r.body[0].applied).toBe(1);
  });

  it('a row the server has moved on from is refused with a conflict', async () => {
    const r = await api()
      .post('/api/sync/batch')
      .set(as('teacher'))
      .send({ items: [item({ clientId: 'e2e-batch-0002-bbbb', payload: { classId: S3, date: '2026-12-19', entries: [{ learnerId: s3Learners[5].id, status: 'absent', baseUpdatedAt: '2020-01-01T00:00:00Z' }] } })] })
      .expect(201);
    expect(r.body[0].status).toBe('partial');
    expect(r.body[0].conflicts).toHaveLength(1);
  });

  it('marks for a locked assessment are rejected, not silently dropped', async () => {
    const locked = assessments.filter((a) => a.status === 'locked')[1];
    const r = await api()
      .post('/api/sync/batch')
      .set(as('teacher'))
      .send({ items: [{ clientId: 'e2e-marks-0003-cccc', kind: 'marks', payload: { assessmentId: locked.id, entries: [{ learnerId: s3Learners[0].id, score: 5 }] } }] })
      .expect(201);
    expect(r.body[0].status).toBe('rejected');
    expect(r.body[0].reason).toMatch(/locked/);
  });
});

describe('admin controls who can do what, per page', () => {
  it('only the IT admin and head can see the access matrix', async () => {
    await api().get('/api/access/matrix').set(as('dos')).expect(403);
    const m = await api().get('/api/access/matrix').set(as('it')).expect(200);
    expect(m.body.roles).toContain('bursar');
    expect(m.body.pages.map((p: any) => p.page)).toContain('fees');
  });

  it('a restricted action cannot go to a role outside its list', async () => {
    await api().put('/api/access/grants').set(as('it')).send({ changes: [{ roleCode: 'teacher', permission: 'marks.lock', granted: true }] }).expect(400);
  });

  it('a denied action cannot be given, even by the admin', async () => {
    await api().put('/api/access/grants').set(as('it')).send({ changes: [{ roleCode: 'teacher', permission: 'fees.edit', granted: true }] }).expect(400);
  });

  it('every page keeps at least one editor, so removing the last one is refused', async () => {
    const r = await api()
      .put('/api/access/grants')
      .set(as('head'))
      .send({
        changes: [
          { roleCode: 'head_teacher', permission: 'learners.edit', granted: false },
          { roleCode: 'dos', permission: 'learners.edit', granted: false },
          { roleCode: 'registrar', permission: 'learners.edit', granted: false },
        ],
      })
      .expect(400);
    expect(r.body.message).toMatch(/at least one role that can edit it/);
    const m = await api().get('/api/access/matrix').set(as('it')).expect(200);
    expect(m.body.grants.dos['learners.edit']).toBe(true);
  });

  it('messaging works without view: the IT admin has no learners view but can send once granted messages.message', async () => {
    await api().get('/api/learners').set(as('it')).expect(403);
    await api().post('/api/messages/sms').set(as('it')).send({ to: '0772100001', body: 'Blocked' }).expect(403);
    await api()
      .put('/api/access/grants')
      .set(as('head'))
      .send({ changes: [{ roleCode: 'it_admin', permission: 'messages.message', granted: true }] })
      .expect(200);
    const sent = await api().post('/api/messages/sms').set(as('it')).send({ to: '0772100001', body: 'Fee reminder' }).expect(201);
    expect(sent.body.status).toBe('queued');
    expect(sent.body.toPhone).toBe('+256772100001');
    await api().get('/api/learners').set(as('it')).expect(403);
  });

  it('removing a print grant stops the receipt, and putting it back restores it', async () => {
    const payment = (await api().get('/api/fees/payments').set(as('bursar'))).body[0];
    await api().get(`/api/fees/payments/${payment.id}/receipt`).set(as('bursar')).expect(200);
    await api().put('/api/access/grants').set(as('head')).send({ changes: [{ roleCode: 'bursar', permission: 'fees.print', granted: false }] }).expect(200);
    await api().get(`/api/fees/payments/${payment.id}/receipt`).set(as('bursar')).expect(403);
    await api().put('/api/access/grants').set(as('head')).send({ changes: [{ roleCode: 'bursar', permission: 'fees.print', granted: true }] }).expect(200);
    await api().get(`/api/fees/payments/${payment.id}/receipt`).set(as('bursar')).expect(200);
  });

  it('sharing needs the page share grant; once given, the recipients inbox shows it', async () => {
    const body = { page: 'reports', toRoles: ['dos'], title: 'Term 3 S.3A overview', body: 'Five report cards approved so far.' };
    await api().post('/api/messages/shares').set(as('class')).send(body).expect(403);
    await api()
      .put('/api/access/grants')
      .set(as('head'))
      .send({ changes: [{ roleCode: 'class_teacher', permission: 'reports.share', granted: true }] })
      .expect(200);
    await api().post('/api/messages/shares').set(as('class')).send(body).expect(201);
    const dosInbox = (await api().get('/api/messages/inbox').set(as('dos'))).body;
    expect(dosInbox.map((s: any) => s.title)).toContain('Term 3 S.3A overview');
    const teacherInbox = (await api().get('/api/messages/inbox').set(as('teacher'))).body;
    expect(teacherInbox.map((s: any) => s.title)).not.toContain('Term 3 S.3A overview');
  });
});

describe('print and save', () => {
  it('a report card prints only for roles with the print grant', async () => {
    const card = (await api().get(`/api/results/cards?classId=${S3}`).set(as('dos'))).body[0];
    await api().get(`/api/results/cards/${card.id}/pdf`).set(as('registrar')).expect(403);
    const r = await api().get(`/api/results/cards/${card.id}/pdf`).set(as('head')).expect(200);
    expect(r.headers['content-type']).toMatch(/application\/pdf/);
  });

  it('the learner list saves as CSV for registrar but not for a teacher', async () => {
    const r = await api().get('/api/learners/export.csv').set(as('registrar')).expect(200);
    expect(r.headers['content-type']).toMatch(/text\/csv/);
    expect(r.text.split('\n')[0]).toContain('admission_no');
    await api().get('/api/learners/export.csv').set(as('teacher')).expect(403);
  });

  it('medical is only for the nurse, and every read of it is logged', async () => {
    const id = s3Learners[0].id;
    await api().get(`/api/learners/${id}/medical`).set(as('registrar')).expect(403);
    await api().get(`/api/learners/${id}/medical`).set(as('nurse')).expect(200);
    const rows = await ds.query(`SELECT count(*)::int AS n FROM audit_logs WHERE table_name = 'learner_medical' AND action = 'read'`);
    expect(rows[0].n).toBeGreaterThanOrEqual(1);
  });
});

describe('report cards follow the rules', () => {
  it('a class with an open assessment cannot generate report cards', async () => {
    await api().post('/api/results/generate').set(as('dos')).send({ classId: S1, termId }).expect(400);
  });

  it('generation skips report cards the head has already approved', async () => {
    const r = await api().post('/api/results/generate').set(as('dos')).send({ classId: S3, termId }).expect(201);
    expect(r.body.skippedApproved).toBe(5);
  });

  it('an approved card cannot be approved again', async () => {
    const approved = (await api().get(`/api/results/cards?classId=${S3}`).set(as('dos'))).body.find((c: any) => c.status === 'approved');
    await api().post(`/api/results/cards/${approved.id}/approve`).set(as('head')).send({}).expect(409);
  });
});

describe('admissions', () => {
  it('an application with missing documents cannot be approved; a complete one becomes a learner', async () => {
    const list = (await api().get('/api/admissions').set(as('registrar'))).body;
    const ready = list.find((a: any) => a.status === 'ready');
    const pending = list.find((a: any) => a.status === 'documents_pending');
    await api().post(`/api/admissions/${pending.id}/approve`).set(as('registrar')).send({ classId: S1 }).expect(409);
    const done = await api().post(`/api/admissions/${ready.id}/approve`).set(as('registrar')).send({ classId: S1 }).expect(201);
    expect(done.body.learner.admissionNo).toMatch(/^ADM 2026\/\d{3}$/);
    const consents = await ds.query(`SELECT count(*)::int AS n FROM parent_consents WHERE learner_id = $1`, [done.body.learner.id]);
    expect(consents[0].n).toBe(1);
  });

  it('a nurse cannot decide an admission', async () => {
    const list = (await api().get('/api/admissions').set(as('registrar'))).body;
    const pending = list.find((a: any) => a.status === 'documents_pending');
    await api().post(`/api/admissions/${pending.id}/approve`).set(as('nurse')).send({ classId: S1 }).expect(403);
  });
});

describe('expenses follow the approval chain', () => {
  it('nobody approves their own expense', async () => {
    const e = (await api().post('/api/finance/expenses').set(as('bursar')).field('description', 'Office paper').field('category', 'stationery').field('amount', '5000')).body;
    await api().post(`/api/finance/expenses/${e.id}/bursar-approve`).set(as('bursar')).expect(403);
  });

  it('a small expense is approved by the bursar alone', async () => {
    const e = (await api().post('/api/finance/expenses').set(as('teacher')).field('description', 'Exercise books').field('category', 'stationery').field('amount', '5000')).body;
    const r = await api().post(`/api/finance/expenses/${e.id}/bursar-approve`).set(as('bursar')).expect(201);
    expect(r.body.status).toBe('approved');
  });

  it('a large expense waits for the head: the DOS cannot approve it, the head can, then the bursar pays', async () => {
    const waiting = (await api().get('/api/finance/expenses?status=bursar_approved').set(as('bursar'))).body[0];
    await api().post(`/api/finance/expenses/${waiting.id}/head-approve`).set(as('dos')).expect(403);
    const approved = await api().post(`/api/finance/expenses/${waiting.id}/head-approve`).set(as('head')).expect(201);
    expect(approved.body.status).toBe('approved');
    const paid = await api().post(`/api/finance/expenses/${waiting.id}/pay`).set(as('bursar')).send({ reference: 'CHQ-0001' }).expect(201);
    expect(paid.body.status).toBe('paid');
  });
});

describe('dashboard is role-aware', () => {
  it('shows the cards the viewer is allowed to see', async () => {
    const d = (await api().get('/api/dashboard').set(as('dos'))).body;
    expect(d.marksOpenForModeration).toBe(1);
    expect(d.feesOutstanding).toBeGreaterThan(0);
    const t = (await api().get('/api/dashboard').set(as('teacher'))).body;
    expect(t.feesOutstanding).toBeUndefined();
    expect(t.marksOpenForModeration).toBeUndefined();
    expect(t.activeLearners).toBeGreaterThan(0);
  });
});

describe('self sign-up needs the school code and an approval', () => {
  const applicant = {
    fullName: 'Nakato Ruth',
    email: 'ruth.nakato@sample.test',
    password: 'a-new-password',
    requestedRole: 'teacher',
  };
  let applicantId: string;

  it('refuses a wrong school code', async () => {
    await api().post('/api/auth/signup').send({ ...applicant, schoolCode: 'WRONG-CODE' }).expect(400);
  });

  it('refuses a role the school gives itself', async () => {
    await api().post('/api/auth/signup').send({ ...applicant, schoolCode: SIGNUP_CODE, requestedRole: 'head_teacher' }).expect(400);
  });

  it('a request with the right code waits as pending, and the person cannot sign in yet', async () => {
    await api().post('/api/auth/signup').send({ ...applicant, schoolCode: SIGNUP_CODE.toLowerCase() }).expect(201);
    const r = await login(applicant.email, applicant.password).expect(403);
    expect(r.body.message).toContain('waiting for the school');
  });

  it('a wrong password gets the usual answer, so the pending state is not revealed to a stranger', async () => {
    await login(applicant.email, 'not-the-password').expect(401);
  });

  it('a second request on the same email is refused', async () => {
    await api().post('/api/auth/signup').send({ ...applicant, schoolCode: SIGNUP_CODE }).expect(409);
  });

  it('the IT admin sees the request, approves it with roles, and the person can then sign in', async () => {
    const list = (await api().get('/api/users').set(as('it'))).body;
    const pending = list.find((u: any) => u.email === applicant.email);
    expect(pending.status).toBe('pending');
    expect(pending.requestedRole).toBe('teacher');
    applicantId = pending.id;
    await api().patch(`/api/users/${applicantId}/roles`).set(as('it')).send({ roles: ['teacher'] }).expect(200);
    await api().patch(`/api/users/${applicantId}/status`).set(as('it')).send({ status: 'active' }).expect(200);

    const r = await login(applicant.email, applicant.password);
    expect(r.body.token).toBeTruthy();
    const me = (await api().get('/api/auth/me').set({ authorization: `Bearer ${r.body.token}` })).body;
    expect(me.permissions).toContain('attendance.view');
    expect(me.permissions).not.toContain('users.view');
  });

  it('the school can switch the account off again, and it cannot sign in', async () => {
    await api().patch(`/api/users/${applicantId}/status`).set(as('it')).send({ status: 'disabled' }).expect(200);
    const r = await login(applicant.email, applicant.password).expect(403);
    expect(r.body.message).toContain('switched off');
  });
});

describe('guardians: one primary at a time', () => {
  const primaryOf = (guardians: any[]) => guardians.filter((g: any) => g.isPrimary);

  it('adding a guardian keeps the current primary unless the new one is marked primary', async () => {
    const learnerId = s3Learners[0].id;
    const before = (await api().get(`/api/learners/${learnerId}`).set(as('registrar'))).body;
    expect(primaryOf(before.guardians)).toHaveLength(1);

    await api().post(`/api/learners/${learnerId}/guardians`).set(as('registrar')).send({ name: 'Test Sponsor', relationship: 'Sponsor', phone: '0701111222' }).expect(201);
    const after = (await api().get(`/api/learners/${learnerId}`).set(as('registrar'))).body;
    expect(primaryOf(after.guardians)).toHaveLength(1);
    expect(primaryOf(after.guardians)[0].id).toBe(primaryOf(before.guardians)[0].id);
    expect(after.guardians.find((g: any) => g.name === 'Test Sponsor').isPrimary).toBe(false);
  });

  it('the only primary guardian cannot be un-marked; another must be marked instead', async () => {
    const learnerId = s3Learners[0].id;
    const body = (await api().get(`/api/learners/${learnerId}`).set(as('registrar'))).body;
    const primary = primaryOf(body.guardians)[0];
    await api().patch(`/api/learners/${learnerId}/guardians/${primary.id}`).set(as('registrar')).send({ isPrimary: false }).expect(400);
  });

  it('marking a new guardian primary moves the primary role', async () => {
    const learnerId = s3Learners[0].id;
    await api().post(`/api/learners/${learnerId}/guardians`).set(as('registrar')).send({ name: 'Second Sponsor', relationship: 'Sponsor', phone: '0702222333', isPrimary: true }).expect(201);
    const body = (await api().get(`/api/learners/${learnerId}`).set(as('registrar'))).body;
    const primaries = primaryOf(body.guardians);
    expect(primaries).toHaveLength(1);
    expect(primaries[0].name).toBe('Second Sponsor');
  });
});

describe('IT admin can edit school setup', () => {
  it('the IT admin can save the grade bands', async () => {
    const bands = [
      { min: 80, grade: 'D1', label: 'Distinction' },
      { min: 0, grade: 'F9', label: 'Fail' },
    ];
    await api().patch('/api/school/grade-bands').set(as('it')).send({ bands }).expect(200);
  });
});

describe('password reset by six-digit code', () => {
  const email = 'reset.test@sample.test';
  const wrongFor = (code: string) => (code === '000000' ? '111111' : '000000');
  let code: string;

  // Moves the last code's creation time back, so the one-minute cooldown does not block the next request.
  const pastCooldown = () =>
    ds.query(`UPDATE password_reset_tokens SET created_at = created_at - interval '2 minutes' WHERE user_id = (SELECT id FROM users WHERE email = $1)`, [email]);

  beforeAll(async () => {
    await api().post('/api/users').set(as('it')).send({ email, fullName: 'Reset Test Person', password: 'first-pass-1', roles: ['teacher'] }).expect(201);
  });

  it('a code is given to a known email, and an unknown email gets the same reply without a code', async () => {
    const known = await api().post('/api/auth/password-reset/request').send({ email }).expect(201);
    expect(known.body.devCode).toMatch(/^\d{6}$/);
    code = known.body.devCode;
    const unknown = await api().post('/api/auth/password-reset/request').send({ email: 'nobody@sample.test' }).expect(201);
    expect(unknown.body.devCode).toBeUndefined();
    expect(unknown.body.message).toBe(known.body.message);
  });

  it('a second request within a minute does not send a new code', async () => {
    const again = await api().post('/api/auth/password-reset/request').send({ email }).expect(201);
    expect(again.body.devCode).toBeUndefined();
  });

  it('a wrong code is refused, and the right code then sets the new password', async () => {
    await api().post('/api/auth/password-reset/confirm').send({ email, code: wrongFor(code), newPassword: 'second-pass-2' }).expect(400);
    await api().post('/api/auth/password-reset/confirm').send({ email, code, newPassword: 'second-pass-2' }).expect(201);
    await login(email, 'second-pass-2').expect(201);
    await login(email, 'first-pass-1').expect(401);
  });

  it('a code cannot be used twice', async () => {
    await api().post('/api/auth/password-reset/confirm').send({ email, code, newPassword: 'third-pass-3' }).expect(400);
  });

  it('five wrong tries stop a code, even the right one', async () => {
    await pastCooldown();
    code = (await api().post('/api/auth/password-reset/request').send({ email }).expect(201)).body.devCode;
    for (let i = 0; i < 5; i++) {
      await api().post('/api/auth/password-reset/confirm').send({ email, code: wrongFor(code), newPassword: 'fourth-pass-4' }).expect(400);
    }
    await api().post('/api/auth/password-reset/confirm').send({ email, code, newPassword: 'fourth-pass-4' }).expect(400);
    await login(email, 'second-pass-2').expect(201);
  });

  it('an expired code is refused', async () => {
    await pastCooldown();
    code = (await api().post('/api/auth/password-reset/request').send({ email }).expect(201)).body.devCode;
    await ds.query(`UPDATE password_reset_tokens SET expires_at = now() - interval '1 minute' WHERE user_id = (SELECT id FROM users WHERE email = $1) AND used_at IS NULL`, [email]);
    await api().post('/api/auth/password-reset/confirm').send({ email, code, newPassword: 'fifth-pass-5' }).expect(400);
  });

  it('a code with the wrong shape is refused before it is checked', async () => {
    await api().post('/api/auth/password-reset/confirm').send({ email, code: 'abc', newPassword: 'fifth-pass-5' }).expect(400);
  });
});

describe('new accounts and repeated wrong passwords', () => {
  it('a new account has a temporary password and cannot use the app until it chooses its own', async () => {
    await api().post('/api/users').set(as('it')).send({ email: 'new.staff@sample.test', fullName: 'New Staff', password: 'first-pass-1', roles: ['teacher'] }).expect(201);
    const first = (await login('new.staff@sample.test', 'first-pass-1').expect(201)).body;
    expect(first.mustChangePassword).toBe(true);
    const h = { authorization: `Bearer ${first.token}` };
    await api().get('/api/learners').set(h).expect(403);
    await api().post('/api/auth/change-password').set(h).send({ currentPassword: 'first-pass-1', newPassword: 'chosen-pass-2' }).expect(201);
    const again = (await login('new.staff@sample.test', 'chosen-pass-2').expect(201)).body;
    expect(again.mustChangePassword).toBe(false);
    await api().get('/api/learners').set({ authorization: `Bearer ${again.token}` }).expect(200);
  });

  it('too many wrong passwords block that email for 15 minutes, even with the right one', async () => {
    await api().post('/api/users').set(as('it')).send({ email: 'lock.test@sample.test', fullName: 'Lock Test', password: 'first-pass-1', roles: ['teacher'] }).expect(201);
    await ds.getRepository(User).update({ email: 'lock.test@sample.test' }, { mustChangePassword: false });
    for (let i = 0; i < 10; i += 1) await login('lock.test@sample.test', 'wrong-pass').expect(401);
    await login('lock.test@sample.test', 'first-pass-1').expect(429);
  });

  it('opening a learner profile leaves an audit row', async () => {
    const learnerId = (await api().get('/api/learners?pageSize=1').set(as('dos')).expect(200)).body.items[0].id;
    await api().get(`/api/learners/${learnerId}`).set(as('dos')).expect(200);
    const rows = await ds.query(`SELECT count(*)::int AS n FROM audit_logs WHERE action = 'read' AND table_name = 'learners' AND record_id = $1`, [learnerId]);
    expect(rows[0].n).toBeGreaterThan(0);
  });
});
