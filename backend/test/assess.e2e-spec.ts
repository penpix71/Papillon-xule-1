import 'reflect-metadata';
import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { createApp } from '../src/main';
import { config } from '../src/config';
import { seed, DEMO_PASSWORD } from '../src/seed/seed';
import { School } from '../src/modules/school/school.entities';
import { UsersService } from '../src/modules/users/users.service';
import { User } from '../src/modules/users/user.entities';
import { Actor } from '../src/common/decorators';
import { permissionsForRoles, resolveTable } from '../src/common/permissions';
import { addDays, kampalaToday } from '../src/modules/billing/billing.rules';

// Assessment modules: UNEB candidate lists, discipline and counselling.
// Runs against the xule_assess database (TEST_DB_NAME). The schema is rebuilt on every run.

const COUNSELLOR_EMAIL = 'counsellor.assess@papillon.example';
const TEST_PASSWORD = 'assess-e2e-pass-1';
const OTHER_HEAD_EMAIL = 'head.assess-other@papillon.example';
const NOTE_MARKER = 'ASSESS-NOTE-MARKER';
const NOTE_MARKER_2 = 'ASSESS-NOTE-MARKER-EDITED';
const UNKNOWN_ID = '00000000-0000-4000-8000-000000000000';

let app: INestApplication;
let ds: DataSource;
let schoolId: string;
let otherSchoolId: string;
const T: Record<string, string> = {};
const emails: Record<string, string> = {};
let classIdByName: Record<string, string> = {};
let yearId: string;
const areaId: Record<string, string> = {};
let s3LearnerId: string;
let s4: any[] = [];
let p7: any[] = [];
let s6: any[] = [];
let uceBatchId: string;
let pleBatchId: string;
const cand: Record<string, string> = {};
let incidentId: string;
let incidentToVoidId: string;
let noteId: string;

const api = () => request(app.getHttpServer());
const as = (who: string) => ({ authorization: `Bearer ${T[who]}` });
const login = (email: string, password = DEMO_PASSWORD) => api().post('/api/auth/login').send({ email, password });
// Reads a binary response (PDF) into a Buffer, so the bytes can be checked.
const binary = (res: any, cb: (err: Error | null, body: Buffer) => void) => {
  const chunks: Buffer[] = [];
  res.on('data', (c: Buffer) => chunks.push(c));
  res.on('end', () => cb(null, Buffer.concat(chunks)));
};
const countSql = async (sql: string, params: unknown[] = []): Promise<number> => {
  const rows = await ds.query(sql, params);
  return Number(rows[0].n);
};

const enrol = async (classId: string, firstName: string, lastName: string, phone: string) =>
  (
    await api()
      .post('/api/learners')
      .set(as('registrar'))
      .send({
        firstName,
        lastName,
        gender: 'female',
        dateOfBirth: '2012-03-01',
        classId,
        boarding: false,
        enrolledOn: '2026-02-02',
        consentGiven: true,
        guardians: [{ name: 'Test Guardian', relationship: 'Mother', phone, isPrimary: true, receivesSms: true }],
      })
      .expect(201)
  ).body;

beforeAll(async () => {
  const reset = new DataSource({ type: 'postgres', ...config.db, entities: [] });
  await reset.initialize();
  await reset.query('DROP SCHEMA IF EXISTS public CASCADE; CREATE SCHEMA public;');
  await reset.destroy();

  app = await createApp();
  await app.init();
  ds = app.get(DataSource);

  const seeded = await seed(app);
  schoolId = seeded.schoolId!;
  for (const a of seeded.accounts!) emails[a.role] = a.email;
  for (const role of ['head_teacher', 'dos', 'registrar', 'teacher', 'class_teacher', 'bursar']) {
    T[role] = (await login(emails[role])).body.token;
  }

  // A counsellor account, the only role besides the head teacher that holds counselling permissions.
  await api()
    .post('/api/users')
    .set(as('head_teacher'))
    .send({ email: COUNSELLOR_EMAIL, fullName: 'Counsellor (test)', password: TEST_PASSWORD, roles: ['counsellor'] })
    .expect(201);
  await ds.getRepository(User).update({ email: COUNSELLOR_EMAIL }, { mustChangePassword: false });
  T.counsellor = (await login(COUNSELLOR_EMAIL, TEST_PASSWORD)).body.token;

  // A second school with its own head teacher, to prove tenant isolation.
  const other = await ds.getRepository(School).save(ds.getRepository(School).create({ name: 'Other Assess School', emisNumber: null, settings: {} }));
  otherSchoolId = other.id;
  const actor: Actor = {
    userId: null as unknown as string,
    schoolId: other.id,
    name: 'test',
    roles: ['head_teacher'],
    permissions: [...permissionsForRoles(resolveTable([]), ['head_teacher'])],
    ip: null,
  };
  await app.get(UsersService).create(actor, { email: OTHER_HEAD_EMAIL, fullName: 'Other Head (test)', password: TEST_PASSWORD, roles: ['head_teacher'] });
  await ds.getRepository(User).update({ email: OTHER_HEAD_EMAIL }, { mustChangePassword: false });
  T.other = (await login(OTHER_HEAD_EMAIL, TEST_PASSWORD)).body.token;

  const classes = (await api().get('/api/school/classes').set(as('dos'))).body;
  classIdByName = Object.fromEntries(classes.map((c: any) => [c.name, c.id]));
  yearId = (await api().get('/api/school/years').set(as('dos'))).body.find((y: any) => y.name === '2026').id;
  s3LearnerId = (await api().get(`/api/learners?classId=${classIdByName['S.3A']}&pageSize=5`).set(as('dos'))).body.items[0].id;

  // Subjects for the three exams. The seed already has UCE subjects (MTH, ENG, BIO, HIS).
  for (const [code, name, curriculum] of [
    ['PLE-ENG', 'English (PLE)', 'PLE'],
    ['PLE-MTH', 'Mathematics (PLE)', 'PLE'],
    ['UACE-PHY', 'Physics (UACE)', 'UACE'],
    ['UACE-CHE', 'Chemistry (UACE)', 'UACE'],
  ]) {
    await api().post('/api/school/learning-areas').set(as('head_teacher')).send({ code, name, curriculum }).expect(201);
  }
  const areas = (await api().get('/api/school/learning-areas').set(as('dos'))).body;
  for (const a of areas) areaId[a.code] = a.id;

  // Candidates: four S.4 learners (UCE), two P.7 learners (PLE), one S.6 learner (UACE).
  s4 = [
    await enrol(classIdByName['S.4A'], 'Ruth', 'Namakula', '0772400001'),
    await enrol(classIdByName['S.4A'], 'Ivan', 'Okidi', '0772400002'),
    await enrol(classIdByName['S.4A'], 'Lydia', 'Akot', '0772400003'),
    await enrol(classIdByName['S.4A'], 'Brenda', 'Odong', '0772400007'),
  ];
  p7 = [await enrol(classIdByName['P.7A'], 'Sam', 'Kato', '0772400004'), await enrol(classIdByName['P.7A'], 'Joy', 'Nabirye', '0772400005')];
  s6 = [await enrol(classIdByName['S.6A'], 'Paul', 'Wasswa', '0772400006')];
}, 180000);

afterAll(async () => {
  await app.close();
});

describe('UNEB: exam levels and batches', () => {
  it('lists the three UNEB exams with their class level and curriculum', async () => {
    const r = await api().get('/api/uneb/exams').set(as('registrar')).expect(200);
    expect(r.body.map((e: any) => e.level)).toEqual(['PLE', 'UCE', 'UACE']);
    expect(r.body.find((e: any) => e.level === 'PLE').classLevel).toBe('P7');
    expect(r.body.find((e: any) => e.level === 'UCE').classLevel).toBe('S4');
    expect(r.body.find((e: any) => e.level === 'UACE').classLevel).toBe('S6');
  });

  it('a teacher cannot open a batch (403)', async () => {
    await api().post('/api/uneb/batches').set(as('teacher')).send({ yearId, examLevel: 'UCE' }).expect(403);
  });

  it('an unknown exam year is refused (404)', async () => {
    await api().post('/api/uneb/batches').set(as('registrar')).send({ yearId: UNKNOWN_ID, examLevel: 'UCE' }).expect(404);
  });

  it('the registrar opens a UCE batch for the year in draft', async () => {
    const r = await api().post('/api/uneb/batches').set(as('registrar')).send({ yearId, examLevel: 'UCE' }).expect(201);
    expect(r.body.status).toBe('draft');
    expect(r.body.examLevel).toBe('UCE');
    expect(r.body.examLabel).toContain('Uganda Certificate');
    uceBatchId = r.body.id;
  });

  it('a second UCE batch for the same year is refused (409)', async () => {
    await api().post('/api/uneb/batches').set(as('registrar')).send({ yearId, examLevel: 'UCE' }).expect(409);
  });

  it('the registrar opens a PLE batch for the same year', async () => {
    const r = await api().post('/api/uneb/batches').set(as('registrar')).send({ yearId, examLevel: 'PLE' }).expect(201);
    pleBatchId = r.body.id;
  });

  it('a learner who is not in S4 cannot be entered for UCE (400)', async () => {
    await api().post(`/api/uneb/batches/${uceBatchId}/candidates`).set(as('registrar')).send({ learnerId: s3LearnerId }).expect(400);
  });

  it('an unknown learner cannot be entered (404)', async () => {
    await api().post(`/api/uneb/batches/${uceBatchId}/candidates`).set(as('registrar')).send({ learnerId: UNKNOWN_ID }).expect(404);
  });

  it('an S4 learner is entered with an index number', async () => {
    const r = await api().post(`/api/uneb/batches/${uceBatchId}/candidates`).set(as('registrar')).send({ learnerId: s4[0].id, indexNumber: 'UCE1001/001' }).expect(201);
    expect(r.body.indexNumber).toBe('UCE1001/001');
    cand.r1 = r.body.id;
  });

  it('the second and third S4 learners are entered; the third has no index number yet', async () => {
    const r2 = await api().post(`/api/uneb/batches/${uceBatchId}/candidates`).set(as('registrar')).send({ learnerId: s4[1].id, indexNumber: 'UCE1001/002' }).expect(201);
    cand.r2 = r2.body.id;
    const r3 = await api().post(`/api/uneb/batches/${uceBatchId}/candidates`).set(as('registrar')).send({ learnerId: s4[2].id }).expect(201);
    expect(r3.body.indexNumber).toBeNull();
    cand.r3 = r3.body.id;
  });

  it('the same learner cannot be entered twice (409)', async () => {
    await api().post(`/api/uneb/batches/${uceBatchId}/candidates`).set(as('registrar')).send({ learnerId: s4[0].id }).expect(409);
  });

  it('an index number already used in the batch is refused (409)', async () => {
    await api().patch(`/api/uneb/candidates/${cand.r3}`).set(as('registrar')).send({ indexNumber: 'UCE1001/001' }).expect(409);
  });

  it('an index number with characters UNEB does not use is refused (400)', async () => {
    await api().patch(`/api/uneb/candidates/${cand.r3}`).set(as('registrar')).send({ indexNumber: 'bad index!' }).expect(400);
  });

  it('a PLE subject cannot be set for a UCE candidate (400)', async () => {
    await api().put(`/api/uneb/candidates/${cand.r1}/subjects`).set(as('registrar')).send({ learningAreaIds: [areaId['PLE-ENG']] }).expect(400);
  });

  it('subjects are set for the first candidate', async () => {
    const r = await api()
      .put(`/api/uneb/candidates/${cand.r1}/subjects`)
      .set(as('registrar'))
      .send({ learningAreaIds: [areaId.MTH, areaId.ENG] })
      .expect(200);
    expect(r.body.subjects).toEqual(['ENG', 'MTH']);
  });

  it('subjects are set for the second candidate', async () => {
    await api().put(`/api/uneb/candidates/${cand.r2}/subjects`).set(as('registrar')).send({ learningAreaIds: [areaId.BIO] }).expect(200);
  });

  it('a subject cannot be listed twice (400)', async () => {
    await api().put(`/api/uneb/candidates/${cand.r2}/subjects`).set(as('registrar')).send({ learningAreaIds: [areaId.BIO, areaId.BIO] }).expect(400);
  });

  it('an index number can be cleared and set again in a draft', async () => {
    const cleared = await api().patch(`/api/uneb/candidates/${cand.r3}`).set(as('registrar')).send({ indexNumber: '' }).expect(200);
    expect(cleared.body.indexNumber).toBeNull();
    const set = await api().patch(`/api/uneb/candidates/${cand.r3}`).set(as('registrar')).send({ indexNumber: 'UCE1001/003' }).expect(200);
    expect(set.body.indexNumber).toBe('UCE1001/003');
  });

  it('a batch cannot be submitted while a candidate has no subjects (400)', async () => {
    await api().post(`/api/uneb/batches/${uceBatchId}/submit`).set(as('registrar')).send({}).expect(400);
  });

  it('subjects are set for the third candidate', async () => {
    await api().put(`/api/uneb/candidates/${cand.r3}/subjects`).set(as('registrar')).send({ learningAreaIds: [areaId.ENG] }).expect(200);
  });

  it('the bursar cannot submit a batch (403)', async () => {
    await api().post(`/api/uneb/batches/${uceBatchId}/submit`).set(as('bursar')).send({}).expect(403);
  });

  it('the registrar submits the batch, which locks it', async () => {
    const r = await api().post(`/api/uneb/batches/${uceBatchId}/submit`).set(as('registrar')).send({ submissionRef: 'UNEB-E2E-1' }).expect(201);
    expect(r.body.status).toBe('submitted');
    expect(r.body.submissionRef).toBe('UNEB-E2E-1');
  });

  it('a submitted batch cannot be submitted again (409)', async () => {
    await api().post(`/api/uneb/batches/${uceBatchId}/submit`).set(as('registrar')).send({}).expect(409);
  });

  it('after submission the registrar cannot add a candidate (403)', async () => {
    await api().post(`/api/uneb/batches/${uceBatchId}/candidates`).set(as('registrar')).send({ learnerId: s4[3].id, reason: 'Late entry request' }).expect(403);
  });

  it('after submission the head teacher must give a reason to add a candidate (400)', async () => {
    await api().post(`/api/uneb/batches/${uceBatchId}/candidates`).set(as('head_teacher')).send({ learnerId: s4[3].id }).expect(400);
  });

  it('the head teacher adds a late candidate with a reason', async () => {
    const r = await api()
      .post(`/api/uneb/batches/${uceBatchId}/candidates`)
      .set(as('head_teacher'))
      .send({ learnerId: s4[3].id, indexNumber: 'UCE1001/004', reason: 'Late registration approved by the board' })
      .expect(201);
    cand.late = r.body.id;
    await api().put(`/api/uneb/candidates/${cand.late}/subjects`).set(as('head_teacher')).send({ learningAreaIds: [areaId.HIS], reason: 'Subject added after submission' }).expect(200);
  });

  it('after submission the registrar cannot change an index number (403)', async () => {
    await api().patch(`/api/uneb/candidates/${cand.r1}`).set(as('registrar')).send({ indexNumber: 'UCE1001/009', reason: 'Correction needed' }).expect(403);
  });

  it('the head teacher changes an index number with a reason, and the change is audited', async () => {
    await api().patch(`/api/uneb/candidates/${cand.r1}`).set(as('head_teacher')).send({ indexNumber: 'UCE1001/009', reason: 'Corrected from UNEB letter' }).expect(200);
    const n = await countSql(
      `SELECT count(*)::int AS n FROM audit_logs WHERE table_name = 'uneb_candidates' AND action = 'update' AND record_id = $1 AND new_value->>'indexNumber' = $2`,
      [cand.r1, 'UCE1001/009'],
    );
    expect(n).toBe(1);
  });

  it('a candidate cannot be taken off a submitted batch (409)', async () => {
    await api().delete(`/api/uneb/candidates/${cand.r2}`).set(as('head_teacher')).expect(409);
  });

  it('the batch shows its candidates with names, class and subjects', async () => {
    const r = await api().get(`/api/uneb/batches/${uceBatchId}`).set(as('dos')).expect(200);
    expect(r.body.status).toBe('submitted');
    expect(r.body.candidates).toHaveLength(4);
    const first = r.body.candidates.find((c: any) => c.id === cand.r1);
    expect(first.indexNumber).toBe('UCE1001/009');
    expect(first.className).toBe('S.4A');
    expect(first.subjects.map((s: any) => s.code)).toEqual(['ENG', 'MTH']);
  });

  it('the batch list shows the candidate count', async () => {
    const r = await api().get('/api/uneb/batches').set(as('registrar')).expect(200);
    const row = r.body.find((b: any) => b.id === uceBatchId);
    expect(row.candidateCount).toBe(4);
  });

  it('the candidate list prints as a PDF', async () => {
    const r = await api().get(`/api/uneb/batches/${uceBatchId}/candidates.pdf`).set(as('registrar')).buffer(true).parse(binary as any).expect(200);
    expect(r.headers['content-type']).toContain('application/pdf');
    expect((r.body as Buffer).toString('latin1', 0, 4)).toBe('%PDF');
  });

  it('the candidate list exports as CSV with index numbers', async () => {
    const r = await api().get(`/api/uneb/batches/${uceBatchId}/candidates.csv`).set(as('registrar')).expect(200);
    expect(r.headers['content-type']).toContain('text/csv');
    expect(r.text.split('\n')[0]).toBe('index_number,admission_no,first_name,last_name,class,exam,subjects');
    expect(r.text).toContain('UCE1001/009');
  });

  it('a teacher cannot print the candidate list (403)', async () => {
    await api().get(`/api/uneb/batches/${uceBatchId}/candidates.pdf`).set(as('teacher')).expect(403);
  });

  it('the bursar cannot export the candidate list (403)', async () => {
    await api().get(`/api/uneb/batches/${uceBatchId}/candidates.csv`).set(as('bursar')).expect(403);
  });

  it('a PDF print and a CSV export are each audited', async () => {
    const n = await countSql(`SELECT count(*)::int AS n FROM audit_logs WHERE table_name = 'uneb_batches' AND action = 'read' AND record_id = $1`, [uceBatchId]);
    expect(n).toBeGreaterThanOrEqual(2);
  });

  it('opening and submitting the batch leave audit rows', async () => {
    const created = await countSql(`SELECT count(*)::int AS n FROM audit_logs WHERE table_name = 'uneb_batches' AND action = 'create' AND record_id = $1`, [uceBatchId]);
    const submitted = await countSql(`SELECT count(*)::int AS n FROM audit_logs WHERE table_name = 'uneb_batches' AND action = 'submit' AND record_id = $1`, [uceBatchId]);
    expect(created).toBe(1);
    expect(submitted).toBe(1);
  });

  it('a draft PLE batch can be printed (it is marked as a draft)', async () => {
    const c1 = await api().post(`/api/uneb/batches/${pleBatchId}/candidates`).set(as('registrar')).send({ learnerId: p7[0].id }).expect(201);
    await api().put(`/api/uneb/candidates/${c1.body.id}/subjects`).set(as('registrar')).send({ learningAreaIds: [areaId['PLE-ENG']] }).expect(200);
    const r = await api().get(`/api/uneb/batches/${pleBatchId}/candidates.pdf`).set(as('registrar')).buffer(true).parse(binary as any).expect(200);
    expect((r.body as Buffer).toString('latin1', 0, 4)).toBe('%PDF');
  });

  it('a bursar cannot set subjects (403)', async () => {
    await api().put(`/api/uneb/candidates/${cand.r3}/subjects`).set(as('bursar')).send({ learningAreaIds: [areaId.ENG] }).expect(403);
  });

  it('another school sees no batches and gets 404 for this one', async () => {
    const list = await api().get('/api/uneb/batches').set({ authorization: `Bearer ${T.other}` }).expect(200);
    expect(list.body).toEqual([]);
    await api().get(`/api/uneb/batches/${uceBatchId}`).set({ authorization: `Bearer ${T.other}` }).expect(404);
    await api().get(`/api/uneb/batches/${uceBatchId}/candidates.pdf`).set({ authorization: `Bearer ${T.other}` }).expect(404);
    await api().get(`/api/uneb/batches/${uceBatchId}/candidates.csv`).set({ authorization: `Bearer ${T.other}` }).expect(404);
  });

  it('another school cannot add to or change this school\u2019s candidates (404)', async () => {
    const h = { authorization: `Bearer ${T.other}` };
    await api().post(`/api/uneb/batches/${uceBatchId}/candidates`).set(h).send({ learnerId: s4[0].id }).expect(404);
    await api().patch(`/api/uneb/candidates/${cand.r1}`).set(h).send({ indexNumber: 'OTHER/001' }).expect(404);
    await api().put(`/api/uneb/candidates/${cand.r1}/subjects`).set(h).send({ learningAreaIds: [areaId.ENG] }).expect(404);
  });
});

describe('discipline: incidents, decisions and parent notices', () => {
  it('a teacher records an incident about an S4 learner', async () => {
    const r = await api()
      .post('/api/discipline/incidents')
      .set(as('teacher'))
      .send({ learnerId: s4[0].id, occurredOn: '2026-12-10', type: 'lateness', description: 'Arrived after the second bell without a note.' })
      .expect(201);
    expect(r.body.status).toBe('open');
    expect(r.body.reportedByName).toBeTruthy();
    incidentId = r.body.id;
  });

  it('an incident needs a known type (400)', async () => {
    await api().post('/api/discipline/incidents').set(as('teacher')).send({ learnerId: s4[0].id, occurredOn: '2026-12-10', type: 'made-up', description: 'Some description' }).expect(400);
  });

  it('a teacher cannot decide an action (403)', async () => {
    await api().post(`/api/discipline/incidents/${incidentId}/actions`).set(as('teacher')).send({ actionType: 'warning' }).expect(403);
  });

  it('a class teacher cannot decide an action (403)', async () => {
    await api().post(`/api/discipline/incidents/${incidentId}/actions`).set(as('class_teacher')).send({ actionType: 'warning' }).expect(403);
  });

  it('the DOS records a warning, and the incident becomes actioned', async () => {
    const r = await api()
      .post(`/api/discipline/incidents/${incidentId}/actions`)
      .set(as('dos'))
      .send({ actionType: 'warning', notes: 'First warning. Parent to be told.' })
      .expect(201);
    expect(r.body.actionLabel).toBe('Warning');
    const list = await api().get(`/api/discipline/incidents?learnerId=${s4[0].id}`).set(as('dos')).expect(200);
    expect(list.body.find((i: any) => i.id === incidentId).status).toBe('actioned');
  });

  it('the bursar cannot see discipline records (403)', async () => {
    await api().get('/api/discipline/incidents').set(as('bursar')).expect(403);
  });

  it('the head teacher notifies the parent, which queues one text through the outbox', async () => {
    const r = await api().post(`/api/discipline/incidents/${incidentId}/notify-parent`).set(as('head_teacher')).expect(201);
    expect(r.body.recipients).toBe(1);
    const n = await countSql(`SELECT count(*)::int AS n FROM messages WHERE school_id = $1 AND reference LIKE $2`, [schoolId, `discipline:${incidentId}:%`]);
    expect(n).toBe(1);
  });

  it('notifying the parent again sends nothing new', async () => {
    await api().post(`/api/discipline/incidents/${incidentId}/notify-parent`).set(as('head_teacher')).expect(201);
    const n = await countSql(`SELECT count(*)::int AS n FROM messages WHERE school_id = $1 AND reference LIKE $2`, [schoolId, `discipline:${incidentId}:%`]);
    expect(n).toBe(1);
  });

  it('a teacher cannot notify a parent (403)', async () => {
    await api().post(`/api/discipline/incidents/${incidentId}/notify-parent`).set(as('teacher')).expect(403);
  });

  it('the notice text names the matter but not the incident description', async () => {
    const rows = await ds.query(`SELECT body FROM messages WHERE school_id = $1 AND reference LIKE $2`, [schoolId, `discipline:${incidentId}:%`]);
    expect(rows[0].body).not.toContain('Arrived after the second bell');
  });

  it('a second incident is recorded for a void test', async () => {
    const r = await api()
      .post('/api/discipline/incidents')
      .set(as('head_teacher'))
      .send({ learnerId: s4[1].id, occurredOn: '2026-12-11', type: 'disrespect', description: 'Spoke rudely to a teacher in class.' })
      .expect(201);
    incidentToVoidId = r.body.id;
  });

  it('the DOS cannot void an incident (403)', async () => {
    await api().delete(`/api/discipline/incidents/${incidentToVoidId}`).set(as('dos')).send({ reason: 'Entered by mistake' }).expect(403);
  });

  it('a void needs a reason (400)', async () => {
    await api().delete(`/api/discipline/incidents/${incidentToVoidId}`).set(as('head_teacher')).send({}).expect(400);
    await api().delete(`/api/discipline/incidents/${incidentToVoidId}`).set(as('head_teacher')).send({ reason: 'no' }).expect(400);
  });

  it('the head teacher voids an incident with a reason. The record is kept.', async () => {
    const r = await api().delete(`/api/discipline/incidents/${incidentToVoidId}`).set(as('head_teacher')).send({ reason: 'Entered against the wrong learner' }).expect(200);
    expect(r.body.ok).toBe(true);
    const n = await countSql(`SELECT count(*)::int AS n FROM discipline_incidents WHERE id = $1 AND status = 'voided' AND void_reason IS NOT NULL`, [incidentToVoidId]);
    expect(n).toBe(1);
  });

  it('a voided incident shows as voided with its reason', async () => {
    const list = await api().get(`/api/discipline/incidents?learnerId=${s4[1].id}`).set(as('head_teacher')).expect(200);
    const row = list.body.find((i: any) => i.id === incidentToVoidId);
    expect(row.status).toBe('voided');
    expect(row.voidReason).toBe('Entered against the wrong learner');
  });

  it('a voided incident cannot be changed, decided or sent to parents (409)', async () => {
    await api().patch(`/api/discipline/incidents/${incidentToVoidId}`).set(as('head_teacher')).send({ description: 'Changed after void' }).expect(409);
    await api().post(`/api/discipline/incidents/${incidentToVoidId}/actions`).set(as('head_teacher')).send({ actionType: 'warning' }).expect(409);
    await api().post(`/api/discipline/incidents/${incidentToVoidId}/notify-parent`).set(as('head_teacher')).expect(409);
  });

  it('a voiding leaves one delete audit row that holds the old status and the reason', async () => {
    const n = await countSql(
      `SELECT count(*)::int AS n FROM audit_logs WHERE table_name = 'discipline_incidents' AND action = 'delete' AND record_id = $1 AND old_value->>'status' = 'open' AND new_value->>'status' = 'voided'`,
      [incidentToVoidId],
    );
    expect(n).toBe(1);
  });

  it('the DOS prints the learner discipline record as a PDF', async () => {
    const r = await api().get(`/api/discipline/learners/${s4[0].id}/record.pdf`).set(as('dos')).buffer(true).parse(binary as any).expect(200);
    expect((r.body as Buffer).toString('latin1', 0, 4)).toBe('%PDF');
  });

  it('a teacher cannot print the discipline record (403)', async () => {
    await api().get(`/api/discipline/learners/${s4[0].id}/record.pdf`).set(as('teacher')).expect(403);
  });

  it('another school sees no incidents and gets 404 for this one', async () => {
    const h = { authorization: `Bearer ${T.other}` };
    expect((await api().get('/api/discipline/incidents').set(h).expect(200)).body).toEqual([]);
    await api().post(`/api/discipline/incidents/${incidentId}/notify-parent`).set(h).expect(404);
    await api().delete(`/api/discipline/incidents/${incidentId}`).set(h).send({ reason: 'Not theirs to void' }).expect(404);
    await api().post('/api/discipline/incidents').set(h).send({ learnerId: s4[0].id, occurredOn: '2026-12-10', type: 'lateness', description: 'Not their learner' }).expect(404);
  });
});

describe('counselling: confidential notes', () => {
  it('the counsellor writes a note about an S4 learner', async () => {
    const r = await api()
      .post('/api/counselling/notes')
      .set(as('counsellor'))
      .send({ learnerId: s4[0].id, notedOn: '2026-12-12', body: `Learner talked about family pressure. ${NOTE_MARKER}` })
      .expect(201);
    expect(r.body.body).toContain(NOTE_MARKER);
    noteId = r.body.id;
  });

  it('a note needs some text (400)', async () => {
    await api().post('/api/counselling/notes').set(as('counsellor')).send({ learnerId: s4[0].id, notedOn: '2026-12-12', body: 'ab' }).expect(400);
  });

  it('the head teacher reads the note', async () => {
    const r = await api().get(`/api/counselling/notes/${noteId}`).set(as('head_teacher')).expect(200);
    expect(r.body.body).toContain(NOTE_MARKER);
  });

  it('the DOS cannot read a counselling note (403)', async () => {
    await api().get(`/api/counselling/notes/${noteId}`).set(as('dos')).expect(403);
    await api().get(`/api/counselling/notes?learnerId=${s4[0].id}`).set(as('dos')).expect(403);
  });

  it('a teacher cannot write a counselling note (403)', async () => {
    await api().post('/api/counselling/notes').set(as('teacher')).send({ learnerId: s4[0].id, notedOn: '2026-12-12', body: 'Teacher trying to write' }).expect(403);
  });

  it('the counsellor lists the notes for a learner', async () => {
    const r = await api().get(`/api/counselling/notes?learnerId=${s4[0].id}`).set(as('counsellor')).expect(200);
    expect(r.body.map((n: any) => n.id)).toContain(noteId);
  });

  it('the counsellor edits the note', async () => {
    const r = await api()
      .patch(`/api/counselling/notes/${noteId}`)
      .set(as('counsellor'))
      .send({ body: `Follow-up held. ${NOTE_MARKER_2}` })
      .expect(200);
    expect(r.body.body).toContain(NOTE_MARKER_2);
  });

  it('audit rows record that the note was created and changed, not what it says', async () => {
    const created = await countSql(`SELECT count(*)::int AS n FROM audit_logs WHERE table_name = 'counselling_notes' AND action = 'create' AND record_id = $1 AND new_value = '{"created": true}'::jsonb`, [noteId]);
    const changed = await countSql(`SELECT count(*)::int AS n FROM audit_logs WHERE table_name = 'counselling_notes' AND action = 'update' AND record_id = $1 AND new_value = '{"changed": true}'::jsonb`, [noteId]);
    expect(created).toBe(1);
    expect(changed).toBe(1);
  });

  it('no audit row anywhere holds note text', async () => {
    const n = await countSql(
      `SELECT count(*)::int AS n FROM audit_logs WHERE old_value::text LIKE $1 OR new_value::text LIKE $1 OR old_value::text LIKE $2 OR new_value::text LIKE $2`,
      [`%${NOTE_MARKER}%`, `%${NOTE_MARKER_2}%`],
    );
    expect(n).toBe(0);
  });

  it('the counsellor and the head teacher print the note as a PDF', async () => {
    const a = await api().get(`/api/counselling/notes/${noteId}/pdf`).set(as('counsellor')).buffer(true).parse(binary as any).expect(200);
    expect((a.body as Buffer).toString('latin1', 0, 4)).toBe('%PDF');
    await api().get(`/api/counselling/notes/${noteId}/pdf`).set(as('head_teacher')).expect(200);
  });

  it('the DOS and the class teacher cannot print the note (403)', async () => {
    await api().get(`/api/counselling/notes/${noteId}/pdf`).set(as('dos')).expect(403);
    await api().get(`/api/counselling/notes/${noteId}/pdf`).set(as('class_teacher')).expect(403);
  });

  it('a print is audited as a read with no note text', async () => {
    const n = await countSql(
      `SELECT count(*)::int AS n FROM audit_logs WHERE table_name = 'counselling_notes' AND action = 'read' AND record_id = $1 AND new_value->>'print' = 'true'`,
      [noteId],
    );
    expect(n).toBeGreaterThanOrEqual(1);
  });

  it('counselling data stays out of the learner profile, the discipline list and the learner export', async () => {
    const profile = await api().get(`/api/learners/${s4[0].id}`).set(as('dos')).expect(200);
    expect(JSON.stringify(profile.body)).not.toContain(NOTE_MARKER);
    const discipline = await api().get(`/api/discipline/incidents?learnerId=${s4[0].id}`).set(as('dos')).expect(200);
    expect(JSON.stringify(discipline.body)).not.toContain(NOTE_MARKER);
    const exported = await api().get('/api/learners/export.csv').set(as('dos')).expect(200);
    expect(exported.text).not.toContain(NOTE_MARKER);
  });

  it('another school cannot read or print the note (404)', async () => {
    const h = { authorization: `Bearer ${T.other}` };
    await api().get(`/api/counselling/notes/${noteId}`).set(h).expect(404);
    await api().get(`/api/counselling/notes/${noteId}/pdf`).set(h).expect(404);
    await api().patch(`/api/counselling/notes/${noteId}`).set(h).send({ body: 'Changed by another school' }).expect(404);
  });

  it('an unknown note is not found (404)', async () => {
    await api().get(`/api/counselling/notes/${UNKNOWN_ID}`).set(as('counsellor')).expect(404);
  });
});

describe('printing stops while the school is frozen', () => {
  beforeAll(async () => {
    const owner = (await api().post('/api/platform/login').send({ email: process.env.PLATFORM_ADMIN_EMAIL, password: process.env.PLATFORM_ADMIN_PASSWORD })).body.token;
    // A monthly plan that started 40 days ago leaves the school frozen with its balance owed.
    await api()
      .put(`/api/platform/schools/${schoolId}/subscription`)
      .set({ authorization: `Bearer ${owner}` })
      .send({ planAmount: 100000, cycleMonths: 1, startsOn: addDays(kampalaToday(), -40) })
      .expect(200);
  });

  it('the UNEB candidate list cannot be printed or exported (402)', async () => {
    await api().get(`/api/uneb/batches/${uceBatchId}/candidates.pdf`).set(as('registrar')).expect(402);
    await api().get(`/api/uneb/batches/${uceBatchId}/candidates.csv`).set(as('registrar')).expect(402);
  });

  it('a discipline record cannot be printed (402)', async () => {
    await api().get(`/api/discipline/learners/${s4[0].id}/record.pdf`).set(as('dos')).expect(402);
  });

  it('a counselling note cannot be printed (402)', async () => {
    await api().get(`/api/counselling/notes/${noteId}/pdf`).set(as('counsellor')).expect(402);
  });

  it('the batch and incidents can still be read and recorded', async () => {
    await api().get(`/api/uneb/batches/${uceBatchId}`).set(as('registrar')).expect(200);
    await api().post('/api/discipline/incidents').set(as('teacher')).send({ learnerId: s4[2].id, occurredOn: '2026-12-13', type: 'other', description: 'Recorded while frozen' }).expect(201);
  });
});
