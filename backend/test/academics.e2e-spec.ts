import 'reflect-metadata';
import { randomBytes } from 'crypto';
import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { createApp } from '../src/main';
import { config } from '../src/config';
import { seed, DEMO_PASSWORD } from '../src/seed/seed';
import { UsersService } from '../src/modules/users/users.service';
import { User } from '../src/modules/users/user.entities';
import { School } from '../src/modules/school/school.entities';
import { Actor } from '../src/common/decorators';
import { permissionsForRoles, resolveTable } from '../src/common/permissions';

// Runs against the database named by TEST_DB_NAME (forced in setup-env.ts). The schema is rebuilt on every run.
// Covers the timetable, lesson plans and CBC: clashes, the approval flow, ratings, reports, printing,
// sharing, audit rows and tenant isolation. Accounts come from the seed; new test accounts get random passwords.

let app: INestApplication;
let ds: DataSource;
let schoolId: string;

const T: Record<string, string> = {};
const ID: Record<string, string> = {};
const api = () => request(app.getHttpServer());
const as = (who: string) => ({ authorization: `Bearer ${T[who]}` });
const login = (email: string, password: string) => api().post('/api/auth/login').send({ email, password });
const freshPassword = () => randomBytes(12).toString('base64url');
const auditCount = async (table: string, action: string) =>
  (await ds.query(`SELECT count(*)::int AS n FROM audit_logs WHERE table_name = $1 AND action = $2 AND school_id = $3`, [table, action, schoolId]))[0].n;

// Seed ids, set up in beforeAll.
let S1 = '';
let S3 = '';
let P7 = '';
let TERM = '';
let TERM27 = '';
let MTH = '';
let ENG = '';
let BIO = '';
let HIS = '';
let S3_LEARNER = '';
let L1 = '';
let L2 = '';

// Timetable ids.
let periodP1 = '';
let periodP2 = '';
let periodP3 = '';
let periodTue1 = '';
let periodSpare = '';
let slotA = '';
let slotB = '';
let slotC = '';
let slotFree = '';

// Lesson plan ids.
let planA = '';
let planB = '';
let planC = '';

// CBC ids.
let strandEng = '';
let subListening = '';
let subSpeaking = '';
let subOtherTerm = '';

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
  const emailFor = (role: string) => seeded.accounts!.find((a) => a.role === role)!.email;
  const roles: Record<string, string> = {
    head: 'head_teacher',
    dos: 'dos',
    hod: 'hod',
    classTeacher: 'class_teacher',
    teacher: 'teacher',
    bursar: 'bursar',
    registrar: 'registrar',
  };
  for (const [key, role] of Object.entries(roles)) {
    T[key] = (await login(emailFor(role), DEMO_PASSWORD)).body.token;
    ID[key] = (await api().get('/api/auth/me').set(as(key))).body.user.id;
  }

  const classes = (await api().get('/api/school/classes').set(as('dos'))).body;
  const classId = (name: string) => classes.find((c: any) => c.name === name).id;
  S1 = classId('S.1A');
  S3 = classId('S.3A');
  P7 = classId('P.7A');

  const areas = (await api().get('/api/school/learning-areas').set(as('dos'))).body;
  const areaId = (code: string) => areas.find((a: any) => a.code === code).id;
  MTH = areaId('MTH');
  ENG = areaId('ENG');
  BIO = areaId('BIO');
  HIS = areaId('HIS');

  const terms = (await api().get('/api/school/terms').set(as('dos'))).body;
  TERM = terms.find((t: any) => t.isCurrent).id;
  TERM27 = terms.find((t: any) => t.name === 'Term 1' && String(t.startsOn).startsWith('2027')).id;

  // A second teacher, so that one teacher cannot change another's draft. Created through the API by the head.
  const secondEmail = 'second.teacher@papillon.example.test';
  const secondPassword = freshPassword();
  await api().post('/api/users').set(as('head')).send({ email: secondEmail, fullName: 'Second Teacher', password: secondPassword, roles: ['teacher'] }).expect(201);
  await ds.getRepository(User).update({ email: secondEmail }, { mustChangePassword: false });
  T.teacher2 = (await login(secondEmail, secondPassword)).body.token;
  ID.teacher2 = (await api().get('/api/auth/me').set(as('teacher2'))).body.user.id;

  // A head teacher of another school, for the isolation tests.
  const other = await ds.getRepository(School).save(ds.getRepository(School).create({ name: 'Other Academics School', emisNumber: null, settings: {} }));
  const otherActor: Actor = {
    userId: null as unknown as string,
    schoolId: other.id,
    name: 'test',
    roles: ['head_teacher'],
    permissions: [...permissionsForRoles(resolveTable([]), ['head_teacher'])],
    ip: null,
  };
  const otherEmail = 'other.head@papillon.example.test';
  const otherPassword = freshPassword();
  await app.get(UsersService).create(otherActor, { email: otherEmail, fullName: 'Other Head', password: otherPassword, roles: ['head_teacher'] });
  await ds.getRepository(User).update({ email: otherEmail }, { mustChangePassword: false });
  T.other = (await login(otherEmail, otherPassword)).body.token;

  // Two learners in P.7A, for the CBC tests. Enrolment goes through the registrar's normal route.
  const enrol = async (firstName: string, lastName: string, phone: string) =>
    (
      await api()
        .post('/api/learners')
        .set(as('registrar'))
        .send({
          firstName,
          lastName,
          gender: 'female',
          classId: P7,
          consentGiven: true,
          enrolledOn: '2026-02-02',
          guardians: [{ name: 'Test Guardian', relationship: 'Mother', phone, isPrimary: true, receivesSms: true }],
        })
        .expect(201)
    ).body.id as string;
  L1 = await enrol('Amina', 'Test', '0772300001');
  L2 = await enrol('Brian', 'Sample', '0772300002');
  S3_LEARNER = (await api().get(`/api/learners?classId=${S3}&pageSize=200`).set(as('dos'))).body.items[0].id;
}, 180000);

afterAll(async () => {
  await app.close();
});

describe('timetable: periods', () => {
  it('a DOS sets the periods of the current term', async () => {
    const make = (weekday: number, name: string, startTime: string, endTime: string) =>
      api().post('/api/timetable/periods').set(as('dos')).send({ termId: TERM, weekday, name, startTime, endTime }).expect(201);
    periodP1 = (await make(1, 'P1', '08:00', '08:40')).body.id;
    periodP2 = (await make(1, 'P2', '08:40', '09:20')).body.id;
    periodP3 = (await make(1, 'P3', '09:20', '10:00')).body.id;
    periodTue1 = (await make(2, 'P1', '08:00', '08:40')).body.id;
  });

  it('a period that overlaps another on the same day is refused with a 409 that names it', async () => {
    const r = await api()
      .post('/api/timetable/periods')
      .set(as('dos'))
      .send({ termId: TERM, weekday: 1, name: 'Break', startTime: '08:20', endTime: '08:50' })
      .expect(409);
    expect(r.body.message).toMatch(/Period clash: P/);
  });

  it('a period name used twice on the same day is refused', async () => {
    const r = await api()
      .post('/api/timetable/periods')
      .set(as('dos'))
      .send({ termId: TERM, weekday: 1, name: 'P1', startTime: '10:00', endTime: '10:40' })
      .expect(409);
    expect(r.body.message).toMatch(/already exists/);
  });

  it('the end time must come after the start time', async () => {
    await api().post('/api/timetable/periods').set(as('dos')).send({ termId: TERM, weekday: 3, name: 'Back', startTime: '09:00', endTime: '08:00' }).expect(400);
  });

  it('times must be 24-hour HH:MM', async () => {
    await api().post('/api/timetable/periods').set(as('dos')).send({ termId: TERM, weekday: 3, name: 'Back', startTime: '8:00', endTime: '09:00' }).expect(400);
  });

  it('a teacher cannot set periods', async () => {
    await api().post('/api/timetable/periods').set(as('teacher')).send({ termId: TERM, weekday: 4, name: 'P1', startTime: '08:00', endTime: '08:40' }).expect(403);
  });

  it('a free period can be removed; the periods the DOS created stay', async () => {
    periodSpare = (await api().post('/api/timetable/periods').set(as('dos')).send({ termId: TERM, weekday: 5, name: 'Spare', startTime: '08:00', endTime: '08:40' }).expect(201)).body.id;
    await api().delete(`/api/timetable/periods/${periodSpare}`).set(as('dos')).expect(200);
    const left = (await api().get(`/api/timetable/periods?termId=${TERM}`).set(as('dos')).expect(200)).body;
    expect(left.map((p: any) => p.id)).not.toContain(periodSpare);
  });
});

describe('timetable: lessons are placed without a double booking', () => {
  const slot = (over: Record<string, unknown>) => ({ termId: TERM, learningAreaId: MTH, weekday: 1, periodId: periodP1, ...over });

  it('a DOS places a lesson for S.1A, with a teacher and a room', async () => {
    const r = await api().post('/api/timetable/slots').set(as('dos')).send(slot({ classId: S1, teacherId: ID.teacher, room: 'Lab 1' })).expect(201);
    expect(r.body).toMatchObject({ className: 'S.1A', subject: 'Mathematics', teacher: expect.any(String), room: 'Lab 1' });
    slotA = r.body.id;
  });

  it('the same teacher in the same period for another class is refused, and the 409 names the clash', async () => {
    const r = await api().post('/api/timetable/slots').set(as('dos')).send(slot({ classId: S3, learningAreaId: ENG, teacherId: ID.teacher, room: 'Room 5' })).expect(409);
    expect(r.body.message).toMatch(/Teacher clash/);
    expect(r.body.message).toMatch(/S\.1A/);
  });

  it('the same class in the same period with another teacher is refused', async () => {
    const r = await api().post('/api/timetable/slots').set(as('dos')).send(slot({ classId: S1, learningAreaId: BIO, teacherId: ID.hod, room: 'Room 6' })).expect(409);
    expect(r.body.message).toMatch(/Class clash: S\.1A/);
  });

  it('the same room in the same period is refused, whatever the spacing or case', async () => {
    const r = await api()
      .post('/api/timetable/slots')
      .set(as('dos'))
      .send(slot({ classId: S3, learningAreaId: ENG, teacherId: ID.classTeacher, room: '  LAB   1 ' }))
      .expect(409);
    expect(r.body.message).toMatch(/Room clash/);
  });

  it('the same teacher in another period is allowed', async () => {
    slotB = (await api().post('/api/timetable/slots').set(as('dos')).send(slot({ classId: S3, learningAreaId: ENG, periodId: periodP2, teacherId: ID.teacher, room: 'Room 5' })).expect(201)).body.id;
  });

  it('the same class and room on another weekday is allowed', async () => {
    slotC = (await api().post('/api/timetable/slots').set(as('dos')).send({ termId: TERM, classId: S1, learningAreaId: MTH, weekday: 2, periodId: periodTue1, teacherId: ID.teacher, room: 'Lab 1' }).expect(201)).body.id;
  });

  it('a lesson with no teacher and no room never clashes on either', async () => {
    slotFree = (await api().post('/api/timetable/slots').set(as('dos')).send(slot({ classId: S1, learningAreaId: HIS, periodId: periodP3, teacherId: null, room: null })).expect(201)).body.id;
  });

  it('a person without a teaching role cannot be put on a timetable', async () => {
    const r = await api().post('/api/timetable/slots').set(as('dos')).send(slot({ classId: S3, learningAreaId: BIO, periodId: periodP3, teacherId: ID.bursar })).expect(400);
    expect(r.body.message).toMatch(/does not hold a teaching role/);
  });

  it('a period from another weekday is refused', async () => {
    const r = await api().post('/api/timetable/slots').set(as('dos')).send({ termId: TERM, classId: S3, learningAreaId: BIO, weekday: 2, periodId: periodP2 }).expect(400);
    expect(r.body.message).toMatch(/That period is on Monday, not Tuesday/);
  });

  it('a moved lesson that would collide is refused with a 409', async () => {
    const r = await api().patch(`/api/timetable/slots/${slotC}`).set(as('dos')).send({ weekday: 1, periodId: periodP1 }).expect(409);
    expect(r.body.message).toMatch(/clash/);
  });

  it('a room can be changed on a lesson that does not clash', async () => {
    const r = await api().patch(`/api/timetable/slots/${slotB}`).set(as('dos')).send({ room: 'Room 9' }).expect(200);
    expect(r.body.room).toBe('Room 9');
  });

  it('a teacher cannot place a lesson', async () => {
    await api().post('/api/timetable/slots').set(as('teacher')).send({ termId: TERM, classId: S3, learningAreaId: BIO, weekday: 3, periodId: periodP1 }).expect(403);
  });

  it('a period that a lesson uses cannot be removed', async () => {
    const r = await api().delete(`/api/timetable/periods/${periodP1}`).set(as('dos')).expect(409);
    expect(r.body.message).toMatch(/lesson/);
  });

  it('writes an audit row for each placed lesson', async () => {
    expect(await auditCount('timetable_slots', 'create')).toBeGreaterThanOrEqual(4);
  });
});

describe('timetable: grid, print, share and save', () => {
  it('the class grid shows S.1A by day and period, with free periods', async () => {
    const r = (await api().get(`/api/timetable/grid?termId=${TERM}&classId=${S1}`).set(as('dos')).expect(200)).body;
    expect(r.scope).toMatchObject({ kind: 'class', name: 'S.1A' });
    expect(r.days[0].label).toBe('Monday');
    expect(r.days[0].periods[0].cell.subject).toBe('Mathematics');
    expect(r.days[0].periods[1].cell).toBeNull();
    expect(r.days[0].periods[2].cell.subject).toBe('History');
  });

  it('the teacher grid shows that teacher\'s classes', async () => {
    const r = (await api().get(`/api/timetable/grid?termId=${TERM}&teacherId=${ID.teacher}`).set(as('dos')).expect(200)).body;
    expect(r.scope.kind).toBe('teacher');
    expect(r.days[0].periods[0].cell.className).toBe('S.1A');
    expect(r.days[0].periods[1].cell.className).toBe('S.3A');
  });

  it('lists the people who can be put on a timetable, without the bursar', async () => {
    const r = (await api().get('/api/timetable/teachers').set(as('dos')).expect(200)).body;
    const ids = r.map((t: any) => t.id);
    expect(ids).toContain(ID.teacher);
    expect(ids).toContain(ID.hod);
    expect(ids).not.toContain(ID.bursar);
    await api().get('/api/timetable/teachers').set(as('registrar')).expect(403);
  });

  it('the grid needs exactly one of a class or a teacher', async () => {
    await api().get(`/api/timetable/grid?termId=${TERM}`).set(as('dos')).expect(400);
    await api().get(`/api/timetable/grid?termId=${TERM}&classId=${S1}&teacherId=${ID.teacher}`).set(as('dos')).expect(400);
  });

  it('the weekly PDF prints for the DOS, by class or by teacher', async () => {
    const byClass = await api().get(`/api/timetable/print?termId=${TERM}&classId=${S1}`).set(as('dos')).expect(200);
    expect(byClass.headers['content-type']).toMatch(/application\/pdf/);
    await api().get(`/api/timetable/print?termId=${TERM}&teacherId=${ID.teacher}`).set(as('dos')).expect(200);
  });

  it('a teacher cannot print the timetable', async () => {
    await api().get(`/api/timetable/print?termId=${TERM}&classId=${S1}`).set(as('teacher')).expect(403);
  });

  it('the timetable is shared to a role through the inbox', async () => {
    await api()
      .post('/api/timetable/share')
      .set(as('dos'))
      .send({ termId: TERM, classId: S1, toRoles: ['class_teacher'], title: 'Timetable for S.1A' })
      .expect(201);
    const inbox = (await api().get('/api/messages/inbox').set(as('classTeacher'))).body;
    expect(inbox.map((s: any) => s.title)).toContain('Timetable for S.1A');
  });

  it('a teacher cannot share the timetable', async () => {
    await api().post('/api/timetable/share').set(as('teacher')).send({ termId: TERM, classId: S1, toRoles: ['dos'], title: 'Not allowed' }).expect(403);
  });

  it('the timetable saves as CSV for the DOS, but not for a teacher', async () => {
    const r = await api().get(`/api/timetable/export.csv?termId=${TERM}`).set(as('dos')).expect(200);
    expect(r.headers['content-type']).toMatch(/text\/csv/);
    expect(r.text.split('\n')[0]).toContain('weekday');
    await api().get(`/api/timetable/export.csv?termId=${TERM}`).set(as('teacher')).expect(403);
  });

  it('removing a lesson writes an audit row', async () => {
    await api().delete(`/api/timetable/slots/${slotFree}`).set(as('dos')).expect(200);
    expect(await auditCount('timetable_slots', 'delete')).toBeGreaterThanOrEqual(1);
  });
});

describe('timetable: another school cannot see or change these rows', () => {
  it('shows another school no periods, grid or lessons for this term', async () => {
    await api().get(`/api/timetable/periods?termId=${TERM}`).set(as('other')).expect(400);
    await api().get(`/api/timetable/grid?termId=${TERM}&classId=${S1}`).set(as('other')).expect(400);
    await api().get(`/api/timetable/slots?termId=${TERM}`).set(as('other')).expect(400);
  });

  it('returns 404 for another school\u2019s lesson and period ids', async () => {
    await api().patch(`/api/timetable/slots/${slotA}`).set(as('other')).send({ room: 'Hijacked' }).expect(404);
    await api().delete(`/api/timetable/slots/${slotA}`).set(as('other')).expect(404);
    await api().patch(`/api/timetable/periods/${periodP1}`).set(as('other')).send({ name: 'Hijacked' }).expect(404);
  });

  it('refuses to place a lesson in another school\u2019s term', async () => {
    await api().post('/api/timetable/slots').set(as('other')).send({ termId: TERM, classId: S1, learningAreaId: MTH, weekday: 1, periodId: periodP1 }).expect(400);
  });

  it('our lessons are unchanged after those attempts', async () => {
    const r = (await api().get(`/api/timetable/slots?termId=${TERM}&classId=${S1}`).set(as('dos')).expect(200)).body;
    expect(r.find((s: any) => s.id === slotA).room).toBe('Lab 1');
  });
});

describe('lesson plans: draft, submit, approve or return', () => {
  it('a teacher creates a draft plan for their class and subject', async () => {
    const r = await api()
      .post('/api/lessons/plans')
      .set(as('teacher'))
      .send({ termId: TERM, classId: S1, learningAreaId: MTH, week: 6, date: '2026-10-05', topic: 'Fractions', objectives: 'Add fractions', activities: 'Pair work', resources: 'Fraction cards' })
      .expect(201);
    expect(r.body).toMatchObject({ status: 'draft', teacherId: ID.teacher, className: 'S.1A', subject: 'Mathematics' });
    planA = r.body.id;
  });

  it('the lesson date must fall inside the term', async () => {
    const r = await api()
      .post('/api/lessons/plans')
      .set(as('teacher'))
      .send({ termId: TERM, classId: S1, learningAreaId: MTH, week: 1, date: '2027-03-01', topic: 'Out of term' })
      .expect(400);
    expect(r.body.message).toMatch(/inside Term 3/);
  });

  it('only the author can change a draft: another teacher gets 403', async () => {
    await api().patch(`/api/lessons/plans/${planA}`).set(as('teacher2')).send({ topic: 'Mine now' }).expect(403);
  });

  it('even the head teacher cannot change someone else\u2019s draft', async () => {
    await api().patch(`/api/lessons/plans/${planA}`).set(as('head')).send({ topic: 'Head edit' }).expect(403);
  });

  it('the author changes the draft', async () => {
    const r = await api().patch(`/api/lessons/plans/${planA}`).set(as('teacher')).send({ topic: 'Adding fractions' }).expect(200);
    expect(r.body.topic).toBe('Adding fractions');
  });

  it('the author submits the draft for approval', async () => {
    const r = await api().post(`/api/lessons/plans/${planA}/submit`).set(as('teacher')).expect(201);
    expect(r.body.status).toBe('submitted');
  });

  it('a submitted plan cannot be changed', async () => {
    await api().patch(`/api/lessons/plans/${planA}`).set(as('teacher')).send({ topic: 'Too late' }).expect(409);
  });

  it('a teacher cannot approve', async () => {
    await api().post(`/api/lessons/plans/${planA}/approve`).set(as('teacher')).expect(403);
  });

  it('the class teacher cannot approve', async () => {
    await api().post(`/api/lessons/plans/${planA}/approve`).set(as('classTeacher')).expect(403);
  });

  it('the HOD cannot approve: approval is kept for the DOS and head teacher', async () => {
    await api().post(`/api/lessons/plans/${planA}/approve`).set(as('hod')).expect(403);
  });

  it('the DOS approves the plan', async () => {
    const r = await api().post(`/api/lessons/plans/${planA}/approve`).set(as('dos')).expect(201);
    expect(r.body).toMatchObject({ status: 'approved', decidedByUserId: ID.dos });
  });

  it('an approved plan cannot be approved again', async () => {
    await api().post(`/api/lessons/plans/${planA}/approve`).set(as('dos')).expect(409);
  });

  it('a return needs a reason', async () => {
    planB = (await api().post('/api/lessons/plans').set(as('teacher')).send({ termId: TERM, classId: S1, learningAreaId: MTH, week: 7, date: '2026-10-12', topic: 'Decimals' }).expect(201)).body.id;
    await api().post(`/api/lessons/plans/${planB}/submit`).set(as('teacher')).expect(201);
    await api().post(`/api/lessons/plans/${planB}/return`).set(as('dos')).send({}).expect(400);
  });

  it('the DOS returns the plan with a reason', async () => {
    const r = await api().post(`/api/lessons/plans/${planB}/return`).set(as('dos')).send({ reason: 'Add the group activity' }).expect(201);
    expect(r.body).toMatchObject({ status: 'returned', returnReason: 'Add the group activity' });
  });

  it('a returned plan cannot be edited until the author reopens it', async () => {
    await api().patch(`/api/lessons/plans/${planB}`).set(as('teacher')).send({ topic: 'Decimals and money' }).expect(409);
  });

  it('the author reopens, edits and resubmits, and the DOS approves', async () => {
    expect((await api().post(`/api/lessons/plans/${planB}/reopen`).set(as('teacher')).expect(201)).body.status).toBe('draft');
    await api().patch(`/api/lessons/plans/${planB}`).set(as('teacher')).send({ activities: 'Shop role play' }).expect(200);
    const sub = await api().post(`/api/lessons/plans/${planB}/submit`).set(as('teacher')).expect(201);
    expect(sub.body.returnReason).toBeNull();
    expect((await api().post(`/api/lessons/plans/${planB}/approve`).set(as('dos')).expect(201)).body.status).toBe('approved');
  });

  it('a head teacher cannot approve a plan they wrote themselves', async () => {
    planC = (await api().post('/api/lessons/plans').set(as('head')).send({ termId: TERM, classId: S3, learningAreaId: ENG, week: 8, date: '2026-10-19', topic: 'Reading comprehension' }).expect(201)).body.id;
    await api().post(`/api/lessons/plans/${planC}/submit`).set(as('head')).expect(201);
    const r = await api().post(`/api/lessons/plans/${planC}/approve`).set(as('head')).expect(403);
    expect(r.body.message).toMatch(/own lesson plan/);
  });

  it('the DOS approves the head teacher\u2019s plan', async () => {
    await api().post(`/api/lessons/plans/${planC}/approve`).set(as('dos')).expect(201);
  });

  it('lesson approval cannot be granted to a teacher, even by the head teacher', async () => {
    await api().put('/api/access/grants').set(as('head')).send({ changes: [{ roleCode: 'teacher', permission: 'lessons.approve', granted: true }] }).expect(400);
  });

  it('lists the plans of a class and term', async () => {
    const rows = (await api().get(`/api/lessons/plans?termId=${TERM}&classId=${S1}`).set(as('dos')).expect(200)).body;
    const a = rows.find((p: any) => p.id === planA);
    expect(a.status).toBe('approved');
    expect(a.teacherName).toEqual(expect.any(String));
  });

  it('the plan prints as PDF for the DOS, and not for a teacher', async () => {
    const r = await api().get(`/api/lessons/plans/${planA}/print`).set(as('dos')).expect(200);
    expect(r.headers['content-type']).toMatch(/application\/pdf/);
    await api().get(`/api/lessons/plans/${planA}/print`).set(as('teacher')).expect(403);
  });

  it('the plan is shared to a role through the inbox', async () => {
    await api().post(`/api/lessons/plans/${planA}/share`).set(as('dos')).send({ toRoles: ['class_teacher'], title: 'Fractions lesson plan' }).expect(201);
    const inbox = (await api().get('/api/messages/inbox').set(as('classTeacher'))).body;
    expect(inbox.map((s: any) => s.title)).toContain('Fractions lesson plan');
    await api().post(`/api/lessons/plans/${planA}/share`).set(as('teacher')).send({ toRoles: ['dos'], title: 'Not allowed' }).expect(403);
  });

  it('plans save as CSV for the DOS, but not for a teacher', async () => {
    const r = await api().get(`/api/lessons/export.csv?termId=${TERM}`).set(as('dos')).expect(200);
    expect(r.headers['content-type']).toMatch(/text\/csv/);
    await api().get(`/api/lessons/export.csv?termId=${TERM}`).set(as('teacher')).expect(403);
  });

  it('writes audit rows for create, approve and return', async () => {
    expect(await auditCount('lesson_plans', 'create')).toBeGreaterThanOrEqual(3);
    expect(await auditCount('lesson_plans', 'approve')).toBeGreaterThanOrEqual(3);
    expect(await auditCount('lesson_plans', 'return')).toBeGreaterThanOrEqual(1);
  });
});

describe('lesson plans: another school cannot see or change them', () => {
  it('returns 404 for another school\u2019s plan', async () => {
    await api().get(`/api/lessons/plans/${planA}`).set(as('other')).expect(404);
    await api().patch(`/api/lessons/plans/${planA}`).set(as('other')).send({ topic: 'Hijacked' }).expect(404);
    await api().post(`/api/lessons/plans/${planC}/approve`).set(as('other')).expect(404);
  });

  it('lists nothing for this term in another school', async () => {
    const rows = (await api().get(`/api/lessons/plans?termId=${TERM}`).set(as('other')).expect(200)).body;
    expect(rows).toEqual([]);
  });

  it('our plan is unchanged after those attempts', async () => {
    const r = await api().get(`/api/lessons/plans/${planA}`).set(as('dos')).expect(200);
    expect(r.body.topic).toBe('Adding fractions');
    expect(r.body.status).toBe('approved');
  });
});

describe('CBC: scale, strands and ratings', () => {
  const scaleLabels = [
    { code: 'EE', label: 'Exceeding' },
    { code: 'ME', label: 'Meeting' },
    { code: 'AE', label: 'Approaching' },
    { code: 'BE', label: 'Below' },
  ];

  it('shows the default scale until the school sets one', async () => {
    const r = (await api().get('/api/cbc/scale').set(as('teacher')).expect(200)).body;
    expect(r.isDefault).toBe(true);
    expect(r.labels.map((l: any) => l.code)).toEqual(['EE', 'ME', 'AE', 'BE']);
  });

  it('the class teacher cannot change the scale', async () => {
    await api().put('/api/cbc/scale').set(as('classTeacher')).send({ labels: scaleLabels }).expect(403);
  });

  it('the DOS sets the scale', async () => {
    const r = await api().put('/api/cbc/scale').set(as('dos')).send({ labels: scaleLabels }).expect(200);
    expect(r.body.isDefault).toBe(false);
    expect(r.body.labels[1]).toEqual({ code: 'ME', label: 'Meeting' });
  });

  it('a scale with a repeated code is refused', async () => {
    await api().put('/api/cbc/scale').set(as('dos')).send({ labels: [{ code: 'EE', label: 'A' }, { code: 'ee', label: 'B' }] }).expect(400);
  });

  it('a scale needs at least two labels', async () => {
    await api().put('/api/cbc/scale').set(as('dos')).send({ labels: [{ code: 'EE', label: 'A' }] }).expect(400);
  });

  it('a strand is created for P.7A and English', async () => {
    const r = await api().post('/api/cbc/strands').set(as('teacher')).send({ classId: P7, termId: TERM, learningAreaId: ENG, name: 'Listening and speaking' }).expect(201);
    strandEng = r.body.id;
  });

  it('a strand name is unique within its class, term and subject', async () => {
    await api().post('/api/cbc/strands').set(as('teacher')).send({ classId: P7, termId: TERM, learningAreaId: ENG, name: 'Listening and speaking' }).expect(409);
  });

  it('CBC applies to Nursery to P7 only', async () => {
    const r = await api().post('/api/cbc/strands').set(as('dos')).send({ classId: S1, termId: TERM, learningAreaId: ENG, name: 'Not CBC' }).expect(400);
    expect(r.body.message).toMatch(/Nursery to P7/);
  });

  it('adds two sub-strands to the strand', async () => {
    subListening = (await api().post(`/api/cbc/strands/${strandEng}/sub-strands`).set(as('teacher')).send({ name: 'Listening' }).expect(201)).body.id;
    subSpeaking = (await api().post(`/api/cbc/strands/${strandEng}/sub-strands`).set(as('teacher')).send({ name: 'Speaking' }).expect(201)).body.id;
    await api().post(`/api/cbc/strands/${strandEng}/sub-strands`).set(as('teacher')).send({ name: 'Speaking' }).expect(409);
  });

  it('lists the strands with their sub-strands', async () => {
    const r = (await api().get(`/api/cbc/strands?classId=${P7}&termId=${TERM}&learningAreaId=${ENG}`).set(as('teacher')).expect(200)).body;
    expect(r).toHaveLength(1);
    expect(r[0].subStrands.map((s: any) => s.name)).toEqual(['Listening', 'Speaking']);
  });

  it('the rating sheet lists the active learners of the class', async () => {
    const r = (await api().get(`/api/cbc/sheet?classId=${P7}&termId=${TERM}&learningAreaId=${ENG}`).set(as('teacher')).expect(200)).body;
    expect(r.learners.map((l: any) => l.id).sort()).toEqual([L1, L2].sort());
    expect(r.scale.labels).toHaveLength(4);
    const views = await ds.query(`SELECT count(*)::int AS n FROM audit_logs WHERE table_name = 'cbc_ratings' AND action = 'read' AND record_id = $1`, [P7]);
    expect(views[0].n).toBeGreaterThanOrEqual(1);
  });

  it('a batch of ratings is saved, and sending the same batch again changes nothing', async () => {
    const entries = [
      { learnerId: L1, subStrandId: subListening, rating: 'ME' },
      { learnerId: L1, subStrandId: subSpeaking, rating: 'EE' },
      { learnerId: L2, subStrandId: subListening, rating: 'BE' },
    ];
    expect((await api().put('/api/cbc/ratings').set(as('teacher')).send({ termId: TERM, entries }).expect(200)).body).toEqual({ received: 3, changed: 3 });
    expect((await api().put('/api/cbc/ratings').set(as('teacher')).send({ termId: TERM, entries }).expect(200)).body.changed).toBe(0);
  });

  it('a rating must be on the school scale', async () => {
    await api().put('/api/cbc/ratings').set(as('teacher')).send({ termId: TERM, entries: [{ learnerId: L1, subStrandId: subSpeaking, rating: 'XX' }] }).expect(400);
  });

  it('a learner must be in the class of the strand', async () => {
    await api().put('/api/cbc/ratings').set(as('teacher')).send({ termId: TERM, entries: [{ learnerId: S3_LEARNER, subStrandId: subSpeaking, rating: 'ME' }] }).expect(400);
  });

  it('a sub-strand from another term is refused', async () => {
    const r = await api().post('/api/cbc/strands').set(as('dos')).send({ classId: P7, termId: TERM27, learningAreaId: ENG, name: 'Reading' }).expect(201);
    subOtherTerm = (await api().post(`/api/cbc/strands/${r.body.id}/sub-strands`).set(as('dos')).send({ name: 'Reading sub' }).expect(201)).body.id;
    const bad = await api().put('/api/cbc/ratings').set(as('dos')).send({ termId: TERM, entries: [{ learnerId: L1, subStrandId: subOtherTerm, rating: 'ME' }] }).expect(400);
    expect(bad.body.message).toMatch(/another term/);
  });

  it('a rating is removed by saving it empty', async () => {
    const r = await api().put('/api/cbc/ratings').set(as('teacher')).send({ termId: TERM, entries: [{ learnerId: L2, subStrandId: subListening, rating: null }] }).expect(200);
    expect(r.body.changed).toBe(1);
    const sheet = (await api().get(`/api/cbc/sheet?classId=${P7}&termId=${TERM}&learningAreaId=${ENG}`).set(as('teacher')).expect(200)).body;
    const brian = sheet.learners.find((l: any) => l.id === L2);
    expect(brian.ratings[subListening]).toBeUndefined();
  });

  it('a label still in use cannot be removed from the scale', async () => {
    const r = await api().put('/api/cbc/scale').set(as('dos')).send({ labels: [scaleLabels[0], scaleLabels[2], scaleLabels[3]] }).expect(409);
    expect(r.body.message).toMatch(/ME/);
  });

  it('a strand with ratings cannot be deleted, until the ratings are removed', async () => {
    const temp = (await api().post('/api/cbc/strands').set(as('teacher')).send({ classId: P7, termId: TERM, learningAreaId: ENG, name: 'Temporary' }).expect(201)).body.id;
    const sub = (await api().post(`/api/cbc/strands/${temp}/sub-strands`).set(as('teacher')).send({ name: 'Temporary sub' }).expect(201)).body.id;
    await api().put('/api/cbc/ratings').set(as('teacher')).send({ termId: TERM, entries: [{ learnerId: L1, subStrandId: sub, rating: 'ME' }] }).expect(200);
    await api().delete(`/api/cbc/strands/${temp}`).set(as('teacher')).expect(409);
    await api().put('/api/cbc/ratings').set(as('teacher')).send({ termId: TERM, entries: [{ learnerId: L1, subStrandId: sub, rating: null }] }).expect(200);
    await api().delete(`/api/cbc/strands/${temp}`).set(as('teacher')).expect(200);
  });
});

describe('CBC: term comments, report, print, share and save', () => {
  it('a teacher who is not the class teacher cannot write the term comment', async () => {
    await api().put('/api/cbc/comments').set(as('teacher')).send({ termId: TERM, learnerId: L1, comment: 'Not my class' }).expect(403);
  });

  it('the head sets the class teacher of P.7A', async () => {
    await api().patch(`/api/school/classes/${P7}`).set(as('head')).send({ classTeacherId: ID.classTeacher }).expect(200);
  });

  it('the class teacher writes the term comment', async () => {
    await api().put('/api/cbc/comments').set(as('classTeacher')).send({ termId: TERM, learnerId: L1, comment: 'Reads with confidence and works hard.' }).expect(200);
  });

  it('the learner report shows the ratings, the labels and the comment', async () => {
    const r = (await api().get(`/api/cbc/report/${L1}?termId=${TERM}`).set(as('teacher')).expect(200)).body;
    expect(r.learner.name).toBe('Amina Test');
    expect(r.classTeacher).toEqual(expect.any(String));
    const eng = r.areas.find((a: any) => a.name === 'English Language');
    const listening = eng.strands[0].subStrands.find((s: any) => s.name === 'Listening');
    expect(listening).toMatchObject({ rating: 'ME', label: 'Meeting' });
    expect(r.comment).toBe('Reads with confidence and works hard.');
  });

  it('the report prints as PDF for the head, and not for a teacher', async () => {
    const r = await api().get(`/api/cbc/report/${L1}/pdf?termId=${TERM}`).set(as('head')).expect(200);
    expect(r.headers['content-type']).toMatch(/application\/pdf/);
    await api().get(`/api/cbc/report/${L1}/pdf?termId=${TERM}`).set(as('teacher')).expect(403);
  });

  it('the report is shared to a role through the inbox', async () => {
    await api().post(`/api/cbc/report/${L1}/share`).set(as('dos')).send({ termId: TERM, toRoles: ['class_teacher'], title: 'CBC report: Amina Test' }).expect(201);
    const inbox = (await api().get('/api/messages/inbox').set(as('classTeacher'))).body;
    expect(inbox.map((s: any) => s.title)).toContain('CBC report: Amina Test');
    await api().post(`/api/cbc/report/${L1}/share`).set(as('teacher')).send({ termId: TERM, toRoles: ['dos'], title: 'Not allowed' }).expect(403);
  });

  it('the ratings save as CSV for the DOS, but not for a teacher', async () => {
    const q = `termId=${TERM}&classId=${P7}&learningAreaId=${ENG}`;
    const r = await api().get(`/api/cbc/export.csv?${q}`).set(as('dos')).expect(200);
    expect(r.headers['content-type']).toMatch(/text\/csv/);
    expect(r.text.split('\n')[0]).toContain('admission_no');
    await api().get(`/api/cbc/export.csv?${q}`).set(as('teacher')).expect(403);
  });

  it('writes audit rows for the scale, the ratings and the comment', async () => {
    expect(await auditCount('cbc_scales', 'create')).toBeGreaterThanOrEqual(1);
    expect(await auditCount('cbc_ratings', 'update')).toBeGreaterThanOrEqual(2);
    expect(await auditCount('cbc_term_comments', 'create')).toBeGreaterThanOrEqual(1);
  });
});

describe('CBC: another school cannot see or change these rows', () => {
  it('shows another school no class sheet, strands or export', async () => {
    const q = `classId=${P7}&termId=${TERM}&learningAreaId=${ENG}`;
    await api().get(`/api/cbc/sheet?${q}`).set(as('other')).expect(400);
    await api().get(`/api/cbc/strands?${q}`).set(as('other')).expect(400);
    await api().get(`/api/cbc/export.csv?${q}`).set(as('other')).expect(400);
  });

  it('returns 404 for another school\u2019s learner report and strand', async () => {
    await api().get(`/api/cbc/report/${L1}?termId=${TERM}`).set(as('other')).expect(404);
    await api().patch(`/api/cbc/strands/${strandEng}`).set(as('other')).send({ name: 'Hijacked' }).expect(404);
    await api().post(`/api/cbc/strands/${strandEng}/sub-strands`).set(as('other')).send({ name: 'Hijacked' }).expect(404);
  });

  it('refuses another school\u2019s ratings against our sub-strands', async () => {
    await api().put('/api/cbc/ratings').set(as('other')).send({ termId: TERM, entries: [{ learnerId: L1, subStrandId: subSpeaking, rating: 'AE' }] }).expect(400);
  });

  it('shows another school its own default scale, not ours', async () => {
    const r = (await api().get('/api/cbc/scale').set(as('other')).expect(200)).body;
    expect(r.isDefault).toBe(true);
  });

  it('our ratings are unchanged after those attempts', async () => {
    const r = (await api().get(`/api/cbc/report/${L1}?termId=${TERM}`).set(as('dos')).expect(200)).body;
    const eng = r.areas.find((a: any) => a.name === 'English Language');
    expect(eng.strands[0].subStrands.find((s: any) => s.name === 'Speaking').label).toBe('Exceeding');
  });
});
