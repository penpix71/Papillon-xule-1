import 'reflect-metadata';
import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { createApp } from '../src/main';
import { config } from '../src/config';
import { seed, DEMO_PASSWORD } from '../src/seed/seed';
import { School } from '../src/modules/school/school.entities';
import { User } from '../src/modules/users/user.entities';
import { UsersService } from '../src/modules/users/users.service';
import { makeVerifyToken } from '../src/modules/termreports/termreports.service';

// Runs against the test database (xule_termreports via TEST_DB_NAME, forced in setup-env.ts). The schema is rebuilt on every run.
// Covers: subject teacher entry, DOS delegation by head teacher approval, the EOT stage, validation, print, ZIP names,
// tenant isolation and the public verify endpoint.

let app: INestApplication;
let ds: DataSource;
const T: Record<string, string> = {};
const ID: Record<string, string> = {};
const api = () => request(app.getHttpServer());
const as = (who: string) => ({ authorization: `Bearer ${T[who]}` });
const login = (email: string) => api().post('/api/auth/login').send({ email, password: DEMO_PASSWORD });
const binary = (res: any, cb: (e: Error | null, body: Buffer) => void) => {
  const chunks: Buffer[] = [];
  res.on('data', (c: Buffer) => chunks.push(c));
  res.on('end', () => cb(null, Buffer.concat(chunks)));
};

const MOT_TERM_PREFIX = 'Term 3';
let learners: { id: string; admissionNo: string; name: string }[] = [];

// Values for learner i. Every mark is inside the allowed range. Each paper has its own AOIs, so the two papers differ:
// the merged AOI 1 for learner 1 is (2.6 + 2.4) / 2 = 2.5, and the merged AOI 2 is (2.9 + 3) / 2 = 2.95.
const motRow = (i: number) => ({
  learnerId: learners[i].id,
  aoi1_p1: [3, 2.6, 2.1][i % 3],
  aoi2_p1: [3, 2.9, 2.4][i % 2],
  aoi1_p2: [2.8, 2.4, 2.2][i % 3],
  aoi2_p2: [2.6, 3, 2.1][i % 2],
  mot1: (i * 13) % 101,
  mot2: (i * 17) % 101,
});
// Learner 1's merged AOI 3 is (2.7 + 2.8) / 2 = 2.75.
const eotRow = (i: number) => ({
  learnerId: learners[i].id,
  aoi3_p1: [2.9, 2.7, 2.2][i % 3],
  aoi3_p2: [2.5, 2.8, 2.6][i % 3],
  eot1: (i * 11 + 9) % 101,
  eot2: (i * 19 + 4) % 101,
});

beforeAll(async () => {
  const reset = new DataSource({ type: 'postgres', ...config.db, entities: [] });
  await reset.initialize();
  await reset.query('DROP SCHEMA IF EXISTS public CASCADE; CREATE SCHEMA public;');
  await reset.destroy();

  app = await createApp();
  await app.init();
  ds = app.get(DataSource);
  await seed(app);

  const logins: Record<string, string> = {
    head: 'head@sample.test',
    dos: 'dos@sample.test',
    teacher: 'teacher@sample.test',
    class: 'class.s3@sample.test',
    hod: 'hod.sciences@sample.test',
  };
  for (const [key, email] of Object.entries(logins)) {
    T[key] = (await login(email)).body.token;
  }

  const classes = (await api().get('/api/school/classes').set(as('dos'))).body;
  ID.s3 = classes.find((c: any) => c.name === 'S.3A').id;
  ID.s1 = classes.find((c: any) => c.name === 'S.1A').id;
  const areas = (await api().get('/api/school/learning-areas').set(as('dos'))).body;
  ID.mth = areas.find((a: any) => a.code === 'MTH').id;
  ID.eng = areas.find((a: any) => a.code === 'ENG').id;
  ID.bio = areas.find((a: any) => a.code === 'BIO').id;
  const terms = (await api().get('/api/school/terms').set(as('dos'))).body;
  ID.t3 = terms.find((t: any) => t.isCurrent).id;
  ID.t2 = terms.find((t: any) => t.ordinal === 2 && t.name.startsWith('Term')).id;
  expect(terms.find((t: any) => t.id === ID.t3).name).toBe(MOT_TERM_PREFIX);

  const teachers = (await api().get('/api/term-reports/teachers').set(as('head'))).body;
  ID.teacher = teachers.find((t: any) => t.fullName === 'Subject Teacher (demo)').id;
  ID.head = teachers.find((t: any) => t.fullName === 'Head Teacher (demo)').id;
  ID.dos = teachers.find((t: any) => t.fullName === 'Director of Studies (demo)').id;

  // A second subject teacher, who is not assigned to these subjects. Created through the real API.
  await api()
    .post('/api/users')
    .set(as('head'))
    .send({ email: 'teacher2@sample.test', fullName: 'Second Teacher (test)', password: 'second-teacher-test-1', roles: ['teacher'] })
    .expect(201);
  await ds.getRepository(User).update({ email: 'teacher2@sample.test' }, { mustChangePassword: false });
  T.teacher2 = (await api().post('/api/auth/login').send({ email: 'teacher2@sample.test', password: 'second-teacher-test-1' })).body.token;
  ID.teacher2 = (await api().get('/api/term-reports/teachers').set(as('head'))).body.find((t: any) => t.fullName === 'Second Teacher (test)').id;

  // A third subject teacher, who shares paper 2 of Mathematics with the first. Only the id is needed.
  await api()
    .post('/api/users')
    .set(as('head'))
    .send({ email: 'teacher3@sample.test', fullName: 'Grace Achieng (test)', password: 'third-teacher-test-1', roles: ['teacher'] })
    .expect(201);
  ID.teacher3 = (await api().get('/api/term-reports/teachers').set(as('head'))).body.find((t: any) => t.fullName === 'Grace Achieng (test)').id;

  const list = (await api().get(`/api/learners?classId=${ID.s3}&pageSize=200`).set(as('dos'))).body.items;
  learners = list
    .map((l: any) => ({ id: l.id, admissionNo: l.admissionNo, name: `${l.lastName} ${l.firstName}` }))
    .sort((a: any, b: any) => a.name.localeCompare(b.name));
  expect(learners.length).toBe(40);
}, 180000);

afterAll(async () => {
  await app.close();
});

describe('subject teachers, by paper', () => {
  const put = (area: string, paper: 1 | 2, teacherUserIds: string[], who = 'head') =>
    api().put('/api/term-reports/assignments').set(as(who)).send({ classId: ID.s3, learningAreaId: ID[area], paper, teacherUserIds });

  it('the head teacher assigns the teachers of each paper for MTH and ENG in S.3A; a paper can have two teachers', async () => {
    await put('mth', 1, [ID.teacher]).expect(200);
    const second = await put('mth', 2, [ID.teacher, ID.teacher3]).expect(200);
    expect(second.body.teachers.map((t: any) => t.name).sort()).toEqual(['Grace Achieng (test)', 'Subject Teacher (demo)']);
    await put('eng', 1, [ID.teacher]).expect(200);
    await put('eng', 2, [ID.teacher]).expect(200);
    const list = (await api().get(`/api/term-reports/assignments?classId=${ID.s3}`).set(as('dos'))).body;
    expect(list.length).toBe(5);
    expect(list.filter((r: any) => r.learningAreaId === ID.mth && r.paper === 2).map((r: any) => r.teacherInitials).sort()).toEqual(['G.A.', 'S.T.']);
  });

  it('the DOS cannot set assignments (no marks.setup); a stranger cannot be assigned; a paper other than 1 or 2 is refused', async () => {
    await put('bio', 1, [ID.teacher2], 'dos').expect(403);
    await put('bio', 1, ['00000000-0000-4000-8000-000000000000']).expect(400);
    await api()
      .put('/api/term-reports/assignments')
      .set(as('head'))
      .send({ classId: ID.s3, learningAreaId: ID.bio, paper: 3, teacherUserIds: [ID.teacher2] })
      .expect(400);
  });

  it('a teacher of paper 1 writes paper 1 AOIs and marks; paper 2 AOIs and marks are refused with 403', async () => {
    await put('bio', 1, [ID.teacher2]).expect(200);
    await api()
      .put('/api/term-reports/marks')
      .set(as('teacher2'))
      .send({ classId: ID.s3, learningAreaId: ID.bio, termId: ID.t3, rows: [{ learnerId: learners[0].id, aoi1_p1: 2.6, aoi2_p1: 2.9, mot1: 55 }] })
      .expect(200);
    const denied = await api()
      .put('/api/term-reports/marks')
      .set(as('teacher2'))
      .send({ classId: ID.s3, learningAreaId: ID.bio, termId: ID.t3, rows: [{ learnerId: learners[1].id, mot2: 40 }] })
      .expect(403);
    expect(JSON.stringify(denied.body)).toContain('not assigned to paper 2');
    // An AOI of the other paper is refused too: the AOIs belong to their paper.
    const deniedAoi = await api()
      .put('/api/term-reports/marks')
      .set(as('teacher2'))
      .send({ classId: ID.s3, learningAreaId: ID.bio, termId: ID.t3, rows: [{ learnerId: learners[1].id, aoi1_p2: 2 }] })
      .expect(403);
    expect(JSON.stringify(deniedAoi.body)).toContain('not assigned to paper 2');
    const grid = (await api().get(`/api/term-reports/grid?classId=${ID.s3}&learningAreaId=${ID.bio}&termId=${ID.t3}`).set(as('teacher2'))).body;
    expect(grid.papers.map((p: any) => p.mayEnter)).toEqual([true, false]);
    expect(grid.papers[0].initials).toBe('S.T.');
    expect(grid.editable).toEqual(expect.arrayContaining(['aoi1_p1', 'aoi2_p1', 'mot1']));
    expect(grid.editable).not.toContain('mot2');
    expect(grid.editable).not.toContain('aoi1_p2');
    // Paper 2's values are still shown to this teacher, read only.
    expect(grid.rows[0].marks).toHaveProperty('aoi1_p2');
  });

  it('the head teacher takes a teacher off a paper: that teacher is refused; clearing the paper removes the subject from the class', async () => {
    await put('bio', 1, [ID.teacher, ID.teacher2]).expect(200);
    await put('bio', 1, [ID.teacher2]).expect(200);
    await api()
      .put('/api/term-reports/marks')
      .set(as('teacher'))
      .send({ classId: ID.s3, learningAreaId: ID.bio, termId: ID.t3, rows: [{ learnerId: learners[2].id, mot1: 30 }] })
      .expect(403);
    const cleared = await put('bio', 1, []).expect(200);
    expect(cleared.body.teachers).toEqual([]);
    const list = (await api().get(`/api/term-reports/assignments?classId=${ID.s3}`).set(as('dos'))).body;
    expect(list.some((r: any) => r.learningAreaId === ID.bio)).toBe(false);
  });

  it('the assigned teacher can enter marks; the grid shows the papers they may enter and who entered them', async () => {
    const rows = [0, 1, 2].map(motRow);
    const saved = await api()
      .put('/api/term-reports/marks')
      .set(as('teacher'))
      .send({ classId: ID.s3, learningAreaId: ID.mth, termId: ID.t3, rows })
      .expect(200);
    expect(saved.body.saved).toBe(3);
    const grid = (await api().get(`/api/term-reports/grid?classId=${ID.s3}&learningAreaId=${ID.mth}&termId=${ID.t3}`).set(as('teacher'))).body;
    expect(grid.canEnter).toBe(true);
    expect(grid.stage).toBe('mot');
    expect(grid.papers.map((p: any) => p.mayEnter)).toEqual([true, true]);
    expect(grid.papers[1].initials).toBe('G.A. / S.T.');
    expect(grid.rows[0].enteredBy).toBe('Subject Teacher (demo)');
    expect(grid.rows[0].onBehalfOf).toBeNull();
    expect(grid.rows[0].approvedBy).toBeNull();
    expect(grid.pending).toBeGreaterThan(0);
  });

  it('another teacher gets 403, the class teacher gets 403, the head teacher gets 403', async () => {
    const row = [{ learnerId: learners[5].id, mot1: 50 }];
    await api().put('/api/term-reports/marks').set(as('teacher2')).send({ classId: ID.s3, learningAreaId: ID.mth, termId: ID.t3, rows: row }).expect(403);
    await api().put('/api/term-reports/marks').set(as('class')).send({ classId: ID.s3, learningAreaId: ID.mth, termId: ID.t3, rows: row }).expect(403);
    await api().put('/api/term-reports/marks').set(as('head')).send({ classId: ID.s3, learningAreaId: ID.mth, termId: ID.t3, rows: row }).expect(403);
  });

  it('the DOS gets 403 without an approved delegation', async () => {
    const row = [{ learnerId: learners[5].id, mot1: 50 }];
    await api().put('/api/term-reports/marks').set(as('dos')).send({ classId: ID.s3, learningAreaId: ID.mth, termId: ID.t3, rows: row }).expect(403);
  });

  it('Pending shows on the DOS dashboard per paper until every entry is in; a subject with no teacher says so', async () => {
    const dash = (await api().get(`/api/term-reports/dashboard?termId=${ID.t3}`).set(as('dos'))).body;
    const s3 = dash.classes.find((c: any) => c.className === 'S.3A');
    const mth = s3.subjects.find((s: any) => s.subject === 'Mathematics');
    expect(mth.status).toBe('Pending');
    expect(mth.papers[0].pending).toBeGreaterThan(0);
    expect(mth.papers[1].initials).toBe('G.A. / S.T.');
    const bio = s3.subjects.find((s: any) => s.subject === 'Biology');
    expect(bio.status).toBe('No teacher');
  });
});

describe('the DOS delegation path, per paper', () => {
  let requestId: string;
  let p2RequestId: string;
  const ask = (body: Record<string, unknown>) =>
    api().post('/api/term-reports/delegations').set(as('dos')).send({ classId: ID.s3, termId: ID.t3, ...body });

  it('the DOS asks for one paper of one teacher with a reason; a second request for the same teacher and paper is refused', async () => {
    const created = await ask({ learningAreaId: ID.mth, paper: 1, teacherUserId: ID.teacher, reason: 'Teacher is on sick leave this week' }).expect(201);
    requestId = created.body.id;
    expect(created.body).toMatchObject({ status: 'pending', paper: 1, teacherName: 'Subject Teacher (demo)', subject: 'Mathematics', className: 'S.3A' });
    await ask({ learningAreaId: ID.mth, paper: 1, teacherUserId: ID.teacher, reason: 'Teacher is on sick leave this week' }).expect(409);
  });

  it('a request names a teacher who teaches that paper; the same teacher on the other paper is a separate request', async () => {
    await ask({ learningAreaId: ID.mth, paper: 1, teacherUserId: ID.teacher3, reason: 'Covering for the teacher today' }).expect(400);
    const p2 = await ask({ learningAreaId: ID.mth, paper: 2, teacherUserId: ID.teacher, reason: 'Teacher is away on a course' }).expect(201);
    p2RequestId = p2.body.id;
  });

  it('the head teacher sees the requests; the DOS and the teacher cannot approve them', async () => {
    const seen = (await api().get('/api/term-reports/delegations').set(as('head'))).body;
    expect(seen.some((d: any) => d.id === requestId && d.status === 'pending')).toBe(true);
    await api().post(`/api/term-reports/delegations/${requestId}/approve`).set(as('dos')).send({}).expect(403);
    await api().post(`/api/term-reports/delegations/${requestId}/approve`).set(as('teacher')).send({}).expect(403);
  });

  it('the head teacher approves paper 1 for seven days; the DOS enters paper 1 and the AOIs, but not paper 2; the row shows who entered and who approved', async () => {
    const approved = await api().post(`/api/term-reports/delegations/${requestId}/approve`).set(as('head')).send({}).expect(201);
    expect(approved.body.status).toBe('approved');
    expect(approved.body.approvedByName).toBe('Head Teacher (demo)');
    const days = (new Date(approved.body.expiresAt).getTime() - Date.now()) / 86400000;
    expect(days).toBeGreaterThan(6.9);
    expect(days).toBeLessThan(7.1);

    const p1Rows = [3, 4, 5].map(motRow).map(({ learnerId, aoi1_p1, aoi2_p1, mot1 }) => ({ learnerId, aoi1_p1, aoi2_p1, mot1 }));
    await api().put('/api/term-reports/marks').set(as('dos')).send({ classId: ID.s3, learningAreaId: ID.mth, termId: ID.t3, rows: p1Rows }).expect(200);
    const denied = await api()
      .put('/api/term-reports/marks')
      .set(as('dos'))
      .send({ classId: ID.s3, learningAreaId: ID.mth, termId: ID.t3, rows: [{ learnerId: learners[3].id, mot2: 40 }] })
      .expect(403);
    expect(JSON.stringify(denied.body)).toContain('not assigned to paper 2');
    // The delegation covers paper 1 only, so paper 2's AOI 1 is refused too.
    await api()
      .put('/api/term-reports/marks')
      .set(as('dos'))
      .send({ classId: ID.s3, learningAreaId: ID.mth, termId: ID.t3, rows: [{ learnerId: learners[3].id, aoi1_p2: 2.4 }] })
      .expect(403);

    const grid = (await api().get(`/api/term-reports/grid?classId=${ID.s3}&learningAreaId=${ID.mth}&termId=${ID.t3}`).set(as('dos'))).body;
    expect(grid.canEnter).toBe(true);
    expect(grid.papers.map((p: any) => p.mayEnter)).toEqual([true, false]);
    const row = grid.rows.find((r: any) => r.learnerId === learners[3].id);
    expect(row.enteredBy).toBe('Director of Studies (demo)');
    expect(row.onBehalfOf).toBe('Subject Teacher (demo)');
    expect(row.approvedBy).toBe('Head Teacher (demo)');
    expect(row.approvedAt).not.toBeNull();
  });

  it('the head teacher alone still cannot enter marks, and every write and decision is audited', async () => {
    await api().put('/api/term-reports/marks').set(as('head')).send({ classId: ID.s3, learningAreaId: ID.mth, termId: ID.t3, rows: [{ learnerId: learners[6].id, mot1: 40 }] }).expect(403);
    const writes = await ds.query(`SELECT count(*)::int AS n FROM audit_logs WHERE table_name = 'report_marks' AND user_id = $1`, [ID.dos]);
    expect(writes[0].n).toBeGreaterThan(0);
    const decisions = await ds.query(`SELECT action FROM audit_logs WHERE table_name = 'mark_delegations' ORDER BY id`);
    expect(decisions.map((d: any) => d.action)).toEqual(expect.arrayContaining(['create', 'approve']));
  });

  it('a rejected paper 2 request gives no access to paper 2', async () => {
    await api().post(`/api/term-reports/delegations/${p2RequestId}/reject`).set(as('head')).send({ note: 'Ask the teacher first' }).expect(201);
    await api().put('/api/term-reports/marks').set(as('dos')).send({ classId: ID.s3, learningAreaId: ID.mth, termId: ID.t3, rows: [{ learnerId: learners[0].id, mot2: 10 }] }).expect(403);
    await api().post(`/api/term-reports/delegations/${p2RequestId}/revoke`).set(as('head')).send({}).expect(409);
  });

  it('a revoked approval stops working straight away', async () => {
    const created = await ask({ learningAreaId: ID.eng, paper: 1, teacherUserId: ID.teacher, reason: 'Teacher is away on a course' }).expect(201);
    await api().post(`/api/term-reports/delegations/${created.body.id}/approve`).set(as('head')).send({}).expect(201);
    await api().put('/api/term-reports/marks').set(as('dos')).send({ classId: ID.s3, learningAreaId: ID.eng, termId: ID.t3, rows: [{ learnerId: learners[6].id, mot1: 40 }] }).expect(200);
    await api().post(`/api/term-reports/delegations/${created.body.id}/revoke`).set(as('head')).send({}).expect(201);
    await api().put('/api/term-reports/marks').set(as('dos')).send({ classId: ID.s3, learningAreaId: ID.eng, termId: ID.t3, rows: [{ learnerId: learners[7].id, mot1: 41 }] }).expect(403);
  });
});

describe('validation', () => {
  it('refuses AOI 3.1 and a MOT of 101 with a clear message', async () => {
    const aoi = await api()
      .put('/api/term-reports/marks')
      .set(as('teacher'))
      .send({ classId: ID.s3, learningAreaId: ID.mth, termId: ID.t3, rows: [{ learnerId: learners[0].id, aoi3_p1: 3.1 }] })
      .expect(400);
    expect(JSON.stringify(aoi.body)).toContain('AOI 3 for P1 must be between 0 and 3');
    const mot = await api()
      .put('/api/term-reports/marks')
      .set(as('teacher'))
      .send({ classId: ID.s3, learningAreaId: ID.mth, termId: ID.t3, rows: [{ learnerId: learners[0].id, mot1: 101 }] })
      .expect(400);
    expect(JSON.stringify(mot.body)).toContain('MOT for P1 is above 100');
  });

  it('refuses an EOT above 100 in the same clear words', async () => {
    const eot = await api()
      .put('/api/term-reports/marks')
      .set(as('teacher'))
      .send({ classId: ID.s3, learningAreaId: ID.mth, termId: ID.t3, rows: [{ learnerId: learners[0].id, eot1: 101 }] })
      .expect(400);
    expect(JSON.stringify(eot.body)).toContain('EOT for P1 is above 100');
  });

  it('a learner from another class is refused', async () => {
    const other = (await api().get(`/api/learners?classId=${ID.s1}&pageSize=5`).set(as('dos'))).body.items[0];
    await api()
      .put('/api/term-reports/marks')
      .set(as('teacher'))
      .send({ classId: ID.s3, learningAreaId: ID.mth, termId: ID.t3, rows: [{ learnerId: other.id, mot1: 10 }] })
      .expect(400);
  });
});

describe('the full MOT for S.3A, then the EOT stage', () => {
  it('the teacher enters the MOT for every learner in MTH and ENG, and totals and positions appear', async () => {
    for (const area of ['mth', 'eng']) {
      const rows = learners.map((_, i) => motRow(i));
      await api().put('/api/term-reports/marks').set(as('teacher')).send({ classId: ID.s3, learningAreaId: ID[area], termId: ID.t3, rows }).expect(200);
    }
    const preview = (await api().get(`/api/term-reports/learners/${learners[0].id}/report?termId=${ID.t3}&reportType=MOT`).set(as('dos'))).body;
    expect(preview.total).toMatch(/^\d+ \/ 200$/);
    expect(preview.average).toMatch(/^\d+\.\d%$/);
    expect(preview.position).toMatch(/^(1st|2nd|3rd|\d+th) \/ 40$/);
    expect(preview.classComplete).toBe(true);
    expect(preview.subjects.map((s: any) => s.name).sort()).toEqual(['English Language', 'Mathematics']);
    expect(preview.verifyUrl).toContain('/verify/');
  });

  it('the dashboard shows Complete for both subjects', async () => {
    const dash = (await api().get(`/api/term-reports/dashboard?termId=${ID.t3}`).set(as('dos'))).body;
    const s3 = dash.classes.find((c: any) => c.className === 'S.3A');
    // History has no teacher in this demo, so it stays "No teacher". Only the two assigned subjects must be complete.
    expect(s3.subjects.find((s: any) => s.subject === 'Mathematics').status).toBe('Complete');
    expect(s3.subjects.find((s: any) => s.subject === 'English Language').status).toBe('Complete');
    expect(s3.subjects.find((s: any) => s.subject === 'History').status).toBe('No teacher');
  });

  it('only the DOS can open EOT; the teacher gets 403', async () => {
    await api().post('/api/term-reports/stages/eot/open').set(as('teacher')).send({ classId: ID.s3, termId: ID.t3 }).expect(403);
    await api().post('/api/term-reports/stages/eot/open').set(as('head')).send({ classId: ID.s3, termId: ID.t3 }).expect(403);
    await api().post('/api/term-reports/stages/eot/open').set(as('dos')).send({ classId: ID.s3, termId: ID.t3 }).expect(201);
    await api().post('/api/term-reports/stages/eot/open').set(as('dos')).send({ classId: ID.s3, termId: ID.t3 }).expect(409);
  });

  it('with EOT open, the MOT fields are read only; the EOT fields accept marks', async () => {
    const locked = await api()
      .put('/api/term-reports/marks')
      .set(as('teacher'))
      .send({ classId: ID.s3, learningAreaId: ID.mth, termId: ID.t3, rows: [{ learnerId: learners[0].id, mot1: 60 }] })
      .expect(409);
    expect(JSON.stringify(locked.body)).toContain('read only');
    await api()
      .put('/api/term-reports/marks')
      .set(as('teacher'))
      .send({ classId: ID.s3, learningAreaId: ID.mth, termId: ID.t3, rows: [{ learnerId: learners[0].id, aoi1_p1: 1 }] })
      .expect(409);
    const grid = (await api().get(`/api/term-reports/grid?classId=${ID.s3}&learningAreaId=${ID.mth}&termId=${ID.t3}`).set(as('teacher'))).body;
    expect(grid.stage).toBe('eot');
    // Both papers' AOI 3 and EOT marks are open to this teacher; the MOT AOIs and marks are read only.
    expect(grid.editable).toEqual(expect.arrayContaining(['aoi3_p1', 'aoi3_p2', 'eot1', 'eot2']));
    expect(grid.editable).not.toContain('mot1');
    expect(grid.editable).not.toContain('aoi1_p1');
    for (const area of ['mth', 'eng']) {
      await api()
        .put('/api/term-reports/marks')
        .set(as('teacher'))
        .send({ classId: ID.s3, learningAreaId: ID[area], termId: ID.t3, rows: learners.map((_, i) => eotRow(i)) })
        .expect(200);
    }
  });

  it('the DOS requests an unlock of MOT; it stays read only until the head teacher approves', async () => {
    const req = await api()
      .post('/api/term-reports/delegations/unlock')
      .set(as('dos'))
      .send({ classId: ID.s3, learningAreaId: ID.mth, termId: ID.t3, paper: 1, teacherUserId: ID.teacher, reason: 'Wrong mark typed for P1 in MOT' })
      .expect(201);
    await api()
      .put('/api/term-reports/marks')
      .set(as('teacher'))
      .send({ classId: ID.s3, learningAreaId: ID.mth, termId: ID.t3, rows: [{ learnerId: learners[0].id, mot1: 60 }] })
      .expect(409);
    await api().post(`/api/term-reports/delegations/${req.body.id}/approve`).set(as('head')).send({}).expect(201);
    await api()
      .put('/api/term-reports/marks')
      .set(as('teacher'))
      .send({ classId: ID.s3, learningAreaId: ID.mth, termId: ID.t3, rows: [{ learnerId: learners[0].id, mot1: 60 }] })
      .expect(200);
    // The unlock reopens paper 1's AOI 1-2 as well, but not paper 2's.
    await api()
      .put('/api/term-reports/marks')
      .set(as('teacher'))
      .send({ classId: ID.s3, learningAreaId: ID.mth, termId: ID.t3, rows: [{ learnerId: learners[0].id, aoi2_p1: 2.8 }] })
      .expect(200);
    await api()
      .put('/api/term-reports/marks')
      .set(as('teacher'))
      .send({ classId: ID.s3, learningAreaId: ID.mth, termId: ID.t3, rows: [{ learnerId: learners[0].id, aoi2_p2: 2 }] })
      .expect(409);
    // Unlocking paper 1 does not reopen paper 2.
    await api()
      .put('/api/term-reports/marks')
      .set(as('teacher'))
      .send({ classId: ID.s3, learningAreaId: ID.mth, termId: ID.t3, rows: [{ learnerId: learners[0].id, mot2: 60 }] })
      .expect(409);
    await api().post(`/api/term-reports/delegations/${req.body.id}/revoke`).set(as('head')).send({}).expect(201);
    await api()
      .put('/api/term-reports/marks')
      .set(as('teacher'))
      .send({ classId: ID.s3, learningAreaId: ID.mth, termId: ID.t3, rows: [{ learnerId: learners[0].id, mot1: 61 }] })
      .expect(409);
  });

  it('the EOT preview gives totals and a position from the EOT marks', async () => {
    const preview = (await api().get(`/api/term-reports/learners/${learners[1].id}/report?termId=${ID.t3}&reportType=EOT`).set(as('dos'))).body;
    expect(preview.total).toMatch(/^\d+ \/ 200$/);
    expect(preview.position).toMatch(/ \/ 40$/);
    expect(preview.title).toBe('END OF TERM III REPORT - EOT - 2026');
    expect(preview.learner.term).toBe('III, 2026');
    expect(preview.nextTermLine).toBe('');
    expect(preview.feesLine).toMatch(/^(Nil|UGX [\d,]+|Credit UGX [\d,]+)$/);
    // Mathematics for learner 1. Each paper keeps its own AOIs: P1 has 2.6, 2.9, 2.7 and P2 has 2.4, 3, 2.8.
    // The merged AOIs are 2.5, 2.95 and 2.75, so the average is 8.2 / 3 = 2.733 and Out of 20 is 18.2. MOT exam out of 80: 12.0. EOT exam out of 80: 17.2.
    // Out of 80 = 0.5 x 12.0 + 0.5 x 17.2 = 14.6, so the total is 32.8. The EOT exam alone would have given 35.4.
    // The MOT report for the same learner: merged AOI 1 and 2 average 2.725, so Out of 20 is 18.2 and the total is 30.2.
    const maths = preview.subjects.find((s: any) => s.name === 'Mathematics');
    expect(maths).toMatchObject({ aoiP1: ['2.6', '2.9', '2.7'], aoiP2: ['2.4', '3', '2.8'], out20: '18.2', out80: '14.6', total: '32.8', motTotal: '30.2', paper1Initials: 'S.T.', paper2Initials: 'G.A. / S.T.' });
  });

  it('the next-term line shows for Term II, from the next term in the same year', async () => {
    const t2 = (await api().get(`/api/term-reports/learners/${learners[0].id}/report?termId=${ID.t2}&reportType=MOT`).set(as('dos'))).body;
    expect(t2.nextTermLine).toBe('Next term begins Monday, 24 August 2026');
  });

  it('the teacher cannot enter marks after the DOS closes EOT', async () => {
    await api().post('/api/term-reports/stages/eot/close').set(as('dos')).send({ classId: ID.s3, termId: ID.t3 }).expect(201);
    await api()
      .put('/api/term-reports/marks')
      .set(as('teacher'))
      .send({ classId: ID.s3, learningAreaId: ID.mth, termId: ID.t3, rows: [{ learnerId: learners[0].id, eot1: 70 }] })
      .expect(409);
  });

  it('a closed term locks marks; reopening it lets the teacher write again', async () => {
    await api().post(`/api/school/terms/${ID.t3}/close`).set(as('head')).expect(201);
    await api().post('/api/term-reports/stages/eot/open').set(as('dos')).send({ classId: ID.s3, termId: ID.t3 }).expect(409);
    await api()
      .put('/api/term-reports/marks')
      .set(as('teacher'))
      .send({ classId: ID.s3, learningAreaId: ID.mth, termId: ID.t3, rows: [{ learnerId: learners[0].id, aoi1_p1: 2 }] })
      .expect(409);
    await api().post(`/api/school/terms/${ID.t3}/open`).set(as('head')).expect(201);
  });
});

describe('comments', () => {
  it('the class teacher writes the class comment; the head writes the head comment; each cannot write the other', async () => {
    await api()
      .put('/api/term-reports/comments')
      .set(as('class'))
      .send({ learnerId: learners[0].id, termId: ID.t3, classTeacherComment: 'Keep up the good work.' })
      .expect(200);
    await api()
      .put('/api/term-reports/comments')
      .set(as('class'))
      .send({ learnerId: learners[0].id, termId: ID.t3, headTeacherComment: 'Not allowed.' })
      .expect(403);
    await api()
      .put('/api/term-reports/comments')
      .set(as('head'))
      .send({ learnerId: learners[0].id, termId: ID.t3, headTeacherComment: 'Excellent results.' })
      .expect(200);
    await api()
      .put('/api/term-reports/comments')
      .set(as('teacher'))
      .send({ learnerId: learners[0].id, termId: ID.t3, classTeacherComment: 'Not my class.' })
      .expect(403);
    const list = (await api().get(`/api/term-reports/comments?classId=${ID.s3}&termId=${ID.t3}`).set(as('class'))).body;
    const row = list.rows.find((r: any) => r.learnerId === learners[0].id);
    expect(row.classTeacherComment).toBe('Keep up the good work.');
    expect(row.headTeacherComment).toBe('Excellent results.');
  });
});

describe('printing', () => {
  it('teachers and the head teacher get 403 on print and on the report preview', async () => {
    const body = { termId: ID.t3, reportType: 'EOT', scope: 'learner', learnerId: learners[0].id };
    await api().post('/api/term-reports/print').set(as('teacher')).send(body).expect(403);
    await api().post('/api/term-reports/print').set(as('head')).send(body).expect(403);
    await api().get(`/api/term-reports/learners/${learners[0].id}/report?termId=${ID.t3}&reportType=EOT`).set(as('teacher')).expect(403);
    await api().get(`/api/term-reports/learners/${learners[0].id}/report?termId=${ID.t3}&reportType=EOT`).set(as('head')).expect(403);
  });

  it('a single learner gives one PDF with the right content type and file name', async () => {
    const res = await api()
      .post('/api/term-reports/print')
      .set(as('dos'))
      .send({ termId: ID.t3, reportType: 'EOT', scope: 'learner', learnerId: learners[0].id })
      .buffer(true)
      .parse(binary as any)
      .expect(201);
    expect(res.headers['content-type']).toContain('application/pdf');
    const safeLin = learners[0].admissionNo.replace(/\s+/g, '_').replace(/[\\/:*?"<>|]/g, '');
    expect(res.headers['content-disposition']).toContain(`S.3A_EOT_Term-III_2026_${safeLin}.pdf`);
    expect((res.body as Buffer).subarray(0, 4).toString()).toBe('%PDF');
    expect(countPages(res.body as Buffer)).toBe(1);
  });

  it('a stream gives a ZIP with one PDF for that stream, one learner per page', async () => {
    const res = await api()
      .post('/api/term-reports/print')
      .set(as('dos'))
      .send({ termId: ID.t3, reportType: 'MOT', scope: 'stream', classId: ID.s3 })
      .buffer(true)
      .parse(binary as any)
      .expect(201);
    expect(res.headers['content-type']).toContain('application/zip');
    expect(res.headers['content-disposition']).toContain('MOT_Term-III_2026_S.3A.zip');
    const zip = (res.body as Buffer).toString('latin1');
    expect(zip).toContain('S.3A_MOT_Term-III_2026.pdf');
    expect(zip).not.toContain('S.1A_MOT');
  });

  it('a class gives a ZIP with one PDF per stream of that level, and all classes gives every class', async () => {
    const level = await api()
      .post('/api/term-reports/print')
      .set(as('dos'))
      .send({ termId: ID.t3, reportType: 'EOT', scope: 'class', level: 'S3' })
      .buffer(true)
      .parse(binary as any)
      .expect(201);
    expect(level.headers['content-disposition']).toContain('EOT_Term-III_2026_S.3.zip');
    expect((level.body as Buffer).toString('latin1')).toContain('S.3A_EOT_Term-III_2026.pdf');

    const all = await api()
      .post('/api/term-reports/print')
      .set(as('dos'))
      .send({ termId: ID.t3, reportType: 'MOT', scope: 'all' })
      .buffer(true)
      .parse(binary as any)
      .expect(201);
    expect(all.headers['content-disposition']).toContain('MOT_Term-III_2026_All_classes.zip');
    const zip = (all.body as Buffer).toString('latin1');
    expect(zip).toContain('S.3A_MOT_Term-III_2026.pdf');
    expect(zip).toContain('S.1A_MOT_Term-III_2026.pdf');
  });

  it('another school gets 404 for the learner, the class and the report', async () => {
    const other = await ds.getRepository(School).save(ds.getRepository(School).create({ name: 'Other Test School', settings: {} }));
    // A DOS of the other school, so the request passes the permission check and reaches the tenant check.
    await app.get(UsersService).create(
      { userId: null as unknown as string, schoolId: other.id, name: 'Seed', roles: ['head_teacher'], permissions: [], ip: null },
      { email: 'dos.other@sample.test', fullName: 'Other DOS (test)', password: 'other-dos-test-1', roles: ['dos'] },
    );
    await ds.getRepository(User).update({ email: 'dos.other@sample.test' }, { mustChangePassword: false });
    const token = (await api().post('/api/auth/login').send({ email: 'dos.other@sample.test', password: 'other-dos-test-1' })).body.token;
    const as2 = { authorization: `Bearer ${token}` };
    await api().get(`/api/term-reports/learners/${learners[0].id}/report?termId=${ID.t3}&reportType=MOT`).set(as2).expect(404);
    await api().get(`/api/term-reports/grid?classId=${ID.s3}&learningAreaId=${ID.mth}&termId=${ID.t3}`).set(as2).expect(404);
    await api().post('/api/term-reports/print').set(as2).send({ termId: ID.t3, reportType: 'MOT', scope: 'learner', learnerId: learners[0].id }).expect(404);
    await api().post('/api/term-reports/print').set(as2).send({ termId: ID.t3, reportType: 'MOT', scope: 'stream', classId: ID.s3 }).expect(404);
  });
});

describe('the public verify endpoint', () => {
  it('returns the school, learner, class, term, report type and genuine: true, and no marks', async () => {
    const token = makeVerifyToken('EOT', ID.t3, learners[0].id);
    const res = await api().get(`/api/term-reports/verify/${token}`).expect(200);
    expect(Object.keys(res.body).sort()).toEqual(['className', 'genuine', 'learnerName', 'reportType', 'schoolName', 'termName']);
    expect(res.body.genuine).toBe(true);
    expect(res.body.schoolName).toBe('Sample School');
    expect(res.body.learnerName).toBe(learners[0].name);
    expect(res.body.className).toBe('S.3A');
    expect(res.body.termName).toBe('III, 2026');
    expect(res.body.reportType).toBe('EOT');
    // Every value is a string or the genuine flag. No nested marks object and no number.
    expect(Object.values(res.body).every((v) => typeof v === 'string' || v === true)).toBe(true);
  });

  it('refuses a changed token and a token for another report', async () => {
    const token = makeVerifyToken('EOT', ID.t3, learners[0].id);
    const [body, sig] = token.split('.');
    const forged = Buffer.from(Buffer.from(body, 'base64url').toString('utf8').replace('EOT', 'MOT'), 'utf8').toString('base64url');
    await api().get(`/api/term-reports/verify/${forged}.${sig}`).expect(404);
    await api().get(`/api/term-reports/verify/${body}x.${sig}`).expect(404);
    await api().get('/api/term-reports/verify/not-a-token').expect(404);
  });

  it('the preview gives the verify link that the QR code encodes', async () => {
    const preview = (await api().get(`/api/term-reports/learners/${learners[0].id}/report?termId=${ID.t3}&reportType=EOT`).set(as('dos'))).body;
    const token = preview.verifyUrl.split('/verify/')[1];
    await api().get(`/api/term-reports/verify/${token}`).expect(200);
  });
});

// Counts the pages in a PDF by its /Type /Page objects.
function countPages(pdf: Buffer): number {
  const text = pdf.toString('latin1');
  return (text.match(/\/Type\s*\/Page[^s]/g) ?? []).length;
}
