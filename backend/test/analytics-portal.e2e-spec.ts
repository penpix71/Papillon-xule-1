import 'reflect-metadata';
import { randomBytes } from 'crypto';
import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { createApp } from '../src/main';
import { config } from '../src/config';
import { seed, DEMO_PASSWORD } from '../src/seed/seed';
import { addDays, kampalaToday } from '../src/modules/billing/billing.rules';
import { SchoolSubscription } from '../src/modules/billing/billing.entities';
import { School } from '../src/modules/school/school.entities';
import { UsersService } from '../src/modules/users/users.service';
import { User } from '../src/modules/users/user.entities';
import { Actor } from '../src/common/decorators';
import { permissionsForRoles, resolveTable } from '../src/common/permissions';

// Runs against the database named by TEST_DB_NAME (see setup-env.ts). The schema is rebuilt on every run.
// Accounts and learner ids are read from the database. Passwords for new accounts are generated for each run.

let app: INestApplication;
let ds: DataSource;
let schoolId: string;
let otherSchoolId: string;
let otherHeadEmail: string;
let otherHeadPassword: string;
let parentId: string;
let parentEmail: string;
let parentPassword: string;
let termId: string;
let termStart: string;
let termEnd: string;
let approvedLearnerId: string;
let draftOnlyLearnerId: string;
let unlinkedLearnerId: string;
let teacherUserId: string;
let linkAId: string;
let linkDId: string;
const T: Record<string, string> = {};

const api = () => request(app.getHttpServer());
const as = (who: string) => ({ authorization: `Bearer ${T[who]}` });
const rand = (n = 8) => randomBytes(n).toString('hex');
const binary = (res: any, cb: (err: Error | null, body: Buffer) => void) => {
  const chunks: Buffer[] = [];
  res.on('data', (c: Buffer) => chunks.push(c));
  res.on('end', () => cb(null, Buffer.concat(chunks)));
};

async function scalar(sql: string, params: unknown[]): Promise<number> {
  const rows: { n: number }[] = await ds.query(sql, params);
  return rows[0].n;
}

async function accountOf(role: string, sid: string): Promise<{ id: string; email: string }> {
  const rows: { id: string; email: string }[] = await ds.query(
    `SELECT u.id, u.email FROM users u JOIN role_assignments r ON r.user_id = u.id
     WHERE r.school_id = $1 AND r.role_code = $2 AND u.status = 'active' ORDER BY u.email LIMIT 1`,
    [sid, role],
  );
  return rows[0];
}

async function login(email: string, password: string): Promise<string> {
  const res = await api().post('/api/auth/login').send({ email, password }).expect(201);
  return res.body.token;
}

// The head teacher's own rights, used to create accounts through the real service.
const headActor = (sid: string): Actor => ({
  userId: null as unknown as string,
  schoolId: sid,
  name: 'test',
  roles: ['head_teacher'],
  permissions: [...permissionsForRoles(resolveTable([]), ['head_teacher'])],
  ip: null,
});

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

  for (const role of ['head_teacher', 'dos', 'bursar', 'teacher', 'nurse']) {
    const acct = await accountOf(role, schoolId);
    T[role] = await login(acct.email, DEMO_PASSWORD);
    if (role === 'teacher') teacherUserId = acct.id;
  }

  const term = (
    await ds.query(
      `SELECT id, to_char(starts_on, 'YYYY-MM-DD') AS "startsOn", to_char(ends_on, 'YYYY-MM-DD') AS "endsOn"
       FROM terms WHERE school_id = $1 AND is_current = true`,
      [schoolId],
    )
  )[0];
  termId = term.id;
  termStart = term.startsOn;
  termEnd = term.endsOn;

  // A parent account, made the way the head teacher makes one.
  parentEmail = `parent.${rand(4)}@portal-test.invalid`;
  parentPassword = `pw-${rand(8)}`;
  await app.get(UsersService).create(headActor(schoolId), { email: parentEmail, fullName: 'Portal Parent', password: parentPassword, roles: ['parent'] });
  await ds.getRepository(User).update({ email: parentEmail }, { mustChangePassword: false });
  parentId = (await ds.query(`SELECT id FROM users WHERE email = $1`, [parentEmail]))[0].id;
  T.parent = await login(parentEmail, parentPassword);

  // A learner with an approved report card, one with only drafts, and one with no card at all.
  approvedLearnerId = (
    await ds.query(`SELECT learner_id AS "learnerId" FROM report_cards WHERE school_id = $1 AND term_id = $2 AND status = 'approved' LIMIT 1`, [schoolId, termId])
  )[0].learnerId;
  draftOnlyLearnerId = (
    await ds.query(
      `SELECT rc.learner_id AS "learnerId" FROM report_cards rc
       WHERE rc.school_id = $1 AND rc.term_id = $2 AND rc.status = 'draft'
         AND NOT EXISTS (SELECT 1 FROM report_cards a WHERE a.school_id = rc.school_id AND a.learner_id = rc.learner_id AND a.status = 'approved')
       LIMIT 1`,
      [schoolId, termId],
    )
  )[0].learnerId;
  unlinkedLearnerId = (
    await ds.query(`SELECT id FROM learners WHERE school_id = $1 AND id <> $2 AND id <> $3 LIMIT 1`, [schoolId, approvedLearnerId, draftOnlyLearnerId])
  )[0].id;

  // A second school, with its own head teacher.
  const other = await ds.getRepository(School).save(ds.getRepository(School).create({ name: 'Other School', emisNumber: null, settings: {} }));
  otherSchoolId = other.id;
  otherHeadEmail = `head.${rand(4)}@other-portal.invalid`;
  otherHeadPassword = `pw-${rand(8)}`;
  await app.get(UsersService).create(headActor(otherSchoolId), { email: otherHeadEmail, fullName: 'Other Head', password: otherHeadPassword, roles: ['head_teacher'] });
  await ds.getRepository(User).update({ email: otherHeadEmail }, { mustChangePassword: false });
  T.otherHead = await login(otherHeadEmail, otherHeadPassword);
}, 180000);

afterAll(async () => {
  await app.close();
});

describe('analytics: who can see what', () => {
  it('a nurse gets neither analytics nor the BoG pack', async () => {
    await api().get('/api/analytics/overview').set(as('nurse')).expect(403);
    await api().get('/api/bog/pack').set(as('nurse')).expect(403);
  });

  it('the bursar gets neither analytics nor the BoG pack by default', async () => {
    await api().get('/api/analytics/overview').set(as('bursar')).expect(403);
    await api().get('/api/bog/pack').set(as('bursar')).expect(403);
  });

  it('the head teacher sees every section, and the figures match the database', async () => {
    const res = await api().get('/api/analytics/overview').set(as('head_teacher')).expect(200);
    const ov = res.body;
    expect(ov.term.id).toBe(termId);
    expect(ov.enrolment.activeLearners).toBe(await scalar(`SELECT COUNT(*)::int AS n FROM learners WHERE school_id = $1 AND status = 'active'`, [schoolId]));
    expect(ov.attendance.daysRecorded).toBe(
      await scalar(`SELECT COUNT(DISTINCT on_date)::int AS n FROM attendance_records WHERE school_id = $1 AND on_date BETWEEN $2 AND $3`, [schoolId, termStart, termEnd]),
    );
    expect(ov.academics.held).toBe(false);
    expect(ov.academics.approvedCards).toBe(
      await scalar(`SELECT COUNT(*)::int AS n FROM report_cards WHERE school_id = $1 AND term_id = $2 AND status = 'approved'`, [schoolId, termId]),
    );
    expect(ov.fees.held).toBe(false);
    expect(ov.fees.amountDue).toBe(await scalar(`SELECT COALESCE(SUM(amount_due), 0)::int AS n FROM invoices WHERE school_id = $1 AND term_id = $2`, [schoolId, termId]));
    expect(ov.fees.amountPaid).toBe(await scalar(`SELECT COALESCE(SUM(amount_paid), 0)::int AS n FROM invoices WHERE school_id = $1 AND term_id = $2`, [schoolId, termId]));
  });

  it('a role given analytics.view still gets only the sections it may see', async () => {
    await api().put('/api/access/grants').set(as('head_teacher')).send({ changes: [{ roleCode: 'teacher', permission: 'analytics.view', granted: true }] }).expect(200);
    try {
      const ov = (await api().get('/api/analytics/overview').set(as('teacher')).expect(200)).body;
      expect(ov.enrolment).not.toBeNull();
      expect(ov.attendance).not.toBeNull();
      expect(ov.academics).toBeNull();
      expect(ov.fees).toBeNull();
    } finally {
      await api().put('/api/access/grants').set(as('head_teacher')).send({ changes: [{ roleCode: 'teacher', permission: 'analytics.view', granted: false }] }).expect(200);
    }
    await api().get('/api/analytics/overview').set(as('teacher')).expect(403);
  });

  it('the BoG pack carries the same enrolment and the basis of its figures', async () => {
    const pack = (await api().get('/api/bog/pack').set(as('dos')).expect(200)).body;
    const ov = (await api().get('/api/analytics/overview').set(as('dos')).expect(200)).body;
    expect(pack.enrolment.activeLearners).toBe(ov.enrolment.activeLearners);
    expect(pack.headlines.length).toBeGreaterThanOrEqual(4);
    expect(pack.basis.length).toBeGreaterThanOrEqual(4);
  });

  it('the PDF and CSV exports are produced, and the export is logged', async () => {
    const pdf = await api().get('/api/analytics/overview.pdf').set(as('head_teacher')).buffer(true).parse(binary).expect(200);
    expect((pdf.body as Buffer).subarray(0, 4).toString()).toBe('%PDF');

    const csv = await api().get('/api/analytics/export.csv').set(as('dos')).buffer(true).parse(binary).expect(200);
    expect(csv.headers['content-type']).toContain('text/csv');
    expect((csv.body as Buffer).toString('utf8').startsWith('section,scope,metric,value')).toBe(true);
    expect(await scalar(`SELECT COUNT(*)::int AS n FROM audit_logs WHERE school_id = $1 AND table_name = 'analytics' AND action = 'generate'`, [schoolId])).toBeGreaterThanOrEqual(1);

    const bogPdf = await api().get('/api/bog/pack.pdf').set(as('dos')).buffer(true).parse(binary).expect(200);
    expect((bogPdf.body as Buffer).subarray(0, 4).toString()).toBe('%PDF');
    await api().get('/api/bog/pack.pdf').set(as('bursar')).expect(403);
    await api().get('/api/bog/pack.csv').set(as('bursar')).expect(403);
  });

  it('opening the overview and the BoG pack on screen is logged as a read', async () => {
    await api().get('/api/analytics/overview').set(as('head_teacher')).expect(200);
    await api().get('/api/bog/pack').set(as('head_teacher')).expect(200);
    expect(await scalar(`SELECT COUNT(*)::int AS n FROM audit_logs WHERE school_id = $1 AND table_name = 'analytics' AND action = 'read'`, [schoolId])).toBeGreaterThanOrEqual(1);
    expect(await scalar(`SELECT COUNT(*)::int AS n FROM audit_logs WHERE school_id = $1 AND table_name = 'bog_pack' AND action = 'read'`, [schoolId])).toBeGreaterThanOrEqual(1);
  });

  it('a summary shared to a role reaches that role\u2019s inbox, and a role without the permission cannot share', async () => {
    await api().post('/api/analytics/shares').set(as('dos')).send({ toRoles: ['head_teacher'], title: 'Term analytics' }).expect(201);
    const inbox = (await api().get('/api/messages/inbox').set(as('head_teacher')).expect(200)).body;
    const shared = inbox.find((s: any) => s.page === 'analytics' && s.title === 'Term analytics');
    expect(shared).toBeDefined();
    expect(shared.body).toContain('Enrolment:');

    await api().post('/api/analytics/shares').set(as('teacher')).send({ toRoles: ['head_teacher'], title: 'Nope' }).expect(403);
    await api().post('/api/analytics/shares').set(as('dos')).send({ toRoles: ['parent'], title: 'Parents' }).expect(400);
  });

  it('a BoG summary is shared the same way, and a bursar cannot share it', async () => {
    await api().post('/api/bog/shares').set(as('dos')).send({ toRoles: ['head_teacher'], title: 'Board pack' }).expect(201);
    const inbox = (await api().get('/api/messages/inbox').set(as('head_teacher')).expect(200)).body;
    expect(inbox.some((s: any) => s.page === 'bog' && s.title === 'Board pack')).toBe(true);
    await api().post('/api/bog/shares').set(as('bursar')).send({ toRoles: ['head_teacher'], title: 'Board pack' }).expect(403);
  });

  it('another school cannot see this school\u2019s term, figures or pack', async () => {
    const other = { authorization: `Bearer ${T.otherHead}` };
    await api().get(`/api/analytics/overview?termId=${termId}`).set(other).expect(400);
    await api().get(`/api/bog/pack?termId=${termId}`).set(other).expect(400);
    await api().post('/api/analytics/shares').set(other).send({ termId, toRoles: ['head_teacher'], title: 'Cross-school' }).expect(400);
    // Without a term, the other school has nothing to show.
    await api().get('/api/analytics/overview').set(other).expect(400);
  });
});

describe('parent portal', () => {
  it('a parent with no link sees no learners', async () => {
    const res = await api().get('/api/portal/learners').set(as('parent')).expect(200);
    expect(res.body).toEqual([]);
  });

  it('staff with learners.edit link the parent account to a learner', async () => {
    const res = await api().post('/api/portal/links').set(as('head_teacher')).send({ userId: parentId, learnerId: approvedLearnerId }).expect(201);
    expect(res.body.fullName).toBe('Portal Parent');
    linkAId = res.body.id;
    expect(await scalar(`SELECT COUNT(*)::int AS n FROM audit_logs WHERE school_id = $1 AND table_name = 'parent_links' AND action = 'create' AND record_id = $2`, [schoolId, linkAId])).toBe(1);
  });

  it('the same link cannot be made twice', async () => {
    await api().post('/api/portal/links').set(as('head_teacher')).send({ userId: parentId, learnerId: approvedLearnerId }).expect(409);
  });

  it('only an account with the Parent role can be linked', async () => {
    await api().post('/api/portal/links').set(as('head_teacher')).send({ userId: teacherUserId, learnerId: approvedLearnerId }).expect(400);
  });

  it('a role without learners.edit cannot link, and a parent cannot link themselves', async () => {
    await api().post('/api/portal/links').set(as('teacher')).send({ userId: parentId, learnerId: unlinkedLearnerId }).expect(403);
    await api().post('/api/portal/links').set(as('parent')).send({ userId: parentId, learnerId: unlinkedLearnerId }).expect(403);
  });

  it('the parent sees the linked learner and nobody else', async () => {
    const res = await api().get('/api/portal/learners').set(as('parent')).expect(200);
    expect(res.body.map((l: any) => l.id)).toEqual([approvedLearnerId]);
    expect(res.body[0].dateOfBirth).toBeUndefined();
  });

  it('the learner page shows approved results, the register and the fee balance, and the look is logged', async () => {
    const res = await api().get(`/api/portal/learners/${approvedLearnerId}`).set(as('parent')).expect(200);
    const body = res.body;
    expect(body.frozen).toBe(false);
    expect(body.results.length).toBe(
      await scalar(`SELECT COUNT(*)::int AS n FROM report_cards WHERE school_id = $1 AND learner_id = $2 AND status = 'approved'`, [schoolId, approvedLearnerId]),
    );
    expect(body.results.every((r: any) => typeof r.overallPercent === 'number')).toBe(true);
    expect(body.invoices.length).toBe(await scalar(`SELECT COUNT(*)::int AS n FROM invoices WHERE school_id = $1 AND learner_id = $2`, [schoolId, approvedLearnerId]));
    expect(body.invoices.every((i: any) => typeof i.balance === 'number' && i.balanceHeld === false)).toBe(true);
    expect(Array.isArray(body.attendance.days)).toBe(true);
    expect(body.attendance.rate === null || typeof body.attendance.rate === 'number').toBe(true);
    expect(await scalar(`SELECT COUNT(*)::int AS n FROM audit_logs WHERE school_id = $1 AND table_name = 'learners' AND action = 'read' AND record_id = $2`, [schoolId, approvedLearnerId])).toBeGreaterThanOrEqual(1);
  });

  it('a learner the parent is not linked to gives 404', async () => {
    await api().get(`/api/portal/learners/${unlinkedLearnerId}`).set(as('parent')).expect(404);
  });

  it('a learner with only draft report cards shows no results to the parent', async () => {
    const link = await api().post('/api/portal/links').set(as('head_teacher')).send({ userId: parentId, learnerId: draftOnlyLearnerId }).expect(201);
    linkDId = link.body.id;
    const res = await api().get(`/api/portal/learners/${draftOnlyLearnerId}`).set(as('parent')).expect(200);
    expect(res.body.results).toEqual([]);
    const list = await api().get('/api/portal/learners').set(as('parent')).expect(200);
    expect(list.body.length).toBe(2);
  });

  it('the head teacher, who has no children linked, sees an empty list', async () => {
    const res = await api().get('/api/portal/learners').set(as('head_teacher')).expect(200);
    expect(res.body).toEqual([]);
  });

  it('another school can neither open the learner nor link a parent to it', async () => {
    const other = { authorization: `Bearer ${T.otherHead}` };
    await api().get(`/api/portal/learners/${approvedLearnerId}`).set(other).expect(404);
    await api().post('/api/portal/links').set(other).send({ userId: parentId, learnerId: approvedLearnerId }).expect(404);
    await api().get(`/api/portal/links?learnerId=${approvedLearnerId}`).set(other).expect(404);
  });

  it('staff can see which parents are linked to a learner', async () => {
    const res = await api().get(`/api/portal/links?learnerId=${approvedLearnerId}`).set(as('dos')).expect(200);
    expect(res.body.length).toBe(1);
    expect(res.body[0].userId).toBe(parentId);
  });

  it('removing a link stops the parent seeing that learner, and the removal is logged', async () => {
    await api().delete(`/api/portal/links/${linkAId}`).set(as('head_teacher')).expect(200);
    expect(await scalar(`SELECT COUNT(*)::int AS n FROM audit_logs WHERE school_id = $1 AND table_name = 'parent_links' AND action = 'delete' AND record_id = $2`, [schoolId, linkAId])).toBe(1);
    const res = await api().get('/api/portal/learners').set(as('parent')).expect(200);
    expect(res.body.map((l: any) => l.id)).toEqual([draftOnlyLearnerId]);
    await api().delete(`/api/portal/links/${linkAId}`).set(as('head_teacher')).expect(404);
  });

  it('a malformed learner id is refused', async () => {
    await api().get('/api/portal/learners/not-an-id').set(as('parent')).expect(400);
  });

  it('a parent cannot open analytics, fees or the BoG pack', async () => {
    await api().get('/api/analytics/overview').set(as('parent')).expect(403);
    await api().get('/api/fees/invoices').set(as('parent')).expect(403);
    await api().get('/api/bog/pack').set(as('parent')).expect(403);
  });
});

describe('when the subscription is frozen', () => {
  let relinkedId: string;

  beforeAll(async () => {
    // The approved learner was unlinked above, so link the parent again for this block.
    const link = await api().post('/api/portal/links').set(as('head_teacher')).send({ userId: parentId, learnerId: approvedLearnerId }).expect(201);
    relinkedId = link.body.id;
    await ds.getRepository(SchoolSubscription).save(
      ds.getRepository(SchoolSubscription).create({ schoolId, planAmount: 100000, cycleMonths: 1, startsOn: addDays(kampalaToday(), -40), graceExtendedUntil: null }),
    );
  });

  afterAll(async () => {
    await ds.getRepository(SchoolSubscription).delete({ schoolId });
    await api().delete(`/api/portal/links/${relinkedId}`).set(as('head_teacher')).expect(200);
  });

  it('the parent sees results and balances held', async () => {
    const res = await api().get(`/api/portal/learners/${approvedLearnerId}`).set(as('parent')).expect(200);
    expect(res.body.frozen).toBe(true);
    expect(res.body.results.every((r: any) => r.resultsHeld === true)).toBe(true);
    expect(res.body.invoices.every((i: any) => i.balance === null && i.balanceHeld === true)).toBe(true);
  });

  it('analytics and the BoG pack hold results and fees, but keep enrolment', async () => {
    const ov = (await api().get('/api/analytics/overview').set(as('dos')).expect(200)).body;
    expect(ov.frozen).toBe(true);
    expect(ov.academics).toEqual({ held: true });
    expect(ov.fees).toEqual({ held: true });
    expect(ov.enrolment).not.toBeNull();
    const pack = (await api().get('/api/bog/pack').set(as('dos')).expect(200)).body;
    expect(pack.academics).toEqual({ held: true });
    expect(pack.fees).toEqual({ held: true });
  });

  it('printing and exports stop with 402', async () => {
    await api().get('/api/analytics/overview.pdf').set(as('dos')).expect(402);
    await api().get('/api/analytics/export.csv').set(as('dos')).expect(402);
    await api().get('/api/bog/pack.pdf').set(as('dos')).expect(402);
    await api().get('/api/bog/pack.csv').set(as('dos')).expect(402);
  });
});
