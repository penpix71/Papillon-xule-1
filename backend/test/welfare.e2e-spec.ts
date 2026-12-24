import 'reflect-metadata';
import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { DataSource, In } from 'typeorm';
import { createApp } from '../src/main';
import { config } from '../src/config';
import { seed } from '../src/seed/seed';
import { UsersService } from '../src/modules/users/users.service';
import { User } from '../src/modules/users/user.entities';
import { School } from '../src/modules/school/school.entities';
import { Actor } from '../src/common/decorators';
import { permissionsForRoles, resolveTable } from '../src/common/permissions';

// Boarding, sick bay, transport and feeding. Runs against the xule_welfare database (forced in setup-env.ts).
// The accounts below are made by this file, with their own test password, so no demo login is used here.

const PASSWORD = 'welfare-test-password-1';
const ACCOUNTS: Record<string, { email: string; name: string; roles: string[] }> = {
  head: { email: 'head.welfare@xule.test', name: 'Head Welfare', roles: ['head_teacher'] },
  warden: { email: 'warden.welfare@xule.test', name: 'Warden Welfare', roles: ['warden'] },
  nurse: { email: 'nurse.welfare@xule.test', name: 'Nurse Welfare', roles: ['nurse'] },
  transport: { email: 'transport.welfare@xule.test', name: 'Transport Welfare', roles: ['transport_officer'] },
  store: { email: 'store.welfare@xule.test', name: 'Store Welfare', roles: ['storekeeper'] },
  bursar: { email: 'bursar.welfare@xule.test', name: 'Bursar Welfare', roles: ['bursar'] },
  teacher: { email: 'teacher.welfare@xule.test', name: 'Teacher Welfare', roles: ['teacher'] },
};

let app: INestApplication;
let ds: DataSource;
let schoolId: string;
const T: Record<string, string> = {};
const api = () => request(app.getHttpServer());
const as = (who: string) => ({ authorization: `Bearer ${T[who]}` });
const login = (email: string) => api().post('/api/auth/login').send({ email, password: PASSWORD });

let termId: string;
let S1: string;
let S3: string;
let s3Learners: any[] = [];
let boardersFree: any[] = [];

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

  // The head teacher account made here is the actor for creating the other test accounts.
  const headActor: Actor = {
    userId: null as unknown as string,
    schoolId,
    name: 'setup',
    roles: ['head_teacher'],
    permissions: [...permissionsForRoles(resolveTable([]), ['head_teacher'])],
    ip: null,
  };
  const users = app.get(UsersService);
  for (const a of Object.values(ACCOUNTS)) {
    await users.create(headActor, { email: a.email, fullName: a.name, password: PASSWORD, roles: a.roles });
  }
  await ds.getRepository(User).update({ email: In(Object.values(ACCOUNTS).map((a) => a.email)) }, { mustChangePassword: false });
  for (const [key, a] of Object.entries(ACCOUNTS)) {
    T[key] = (await login(a.email)).body.token;
  }

  const classes = (await api().get('/api/school/classes').set(as('head'))).body;
  S1 = classes.find((c: any) => c.name === 'S.1A').id;
  S3 = classes.find((c: any) => c.name === 'S.3A').id;
  termId = (await api().get('/api/school/terms').set(as('head'))).body.find((t: any) => t.isCurrent).id;
  s3Learners = (await api().get(`/api/learners?classId=${S3}&pageSize=200`).set(as('head'))).body.items;
}, 180000);

afterAll(async () => {
  await app.close();
});

// Pulls a row count straight from the messages table, so repeated sends can be counted.
const queuedFor = async (prefix: string) => (await ds.query('select count(*)::int as n from messages where reference like $1', [`${prefix}%`]))[0].n;

describe('permissions by role', () => {
  it('a teacher cannot see boarding, sick bay or feeding', async () => {
    await api().get('/api/boarding/dormitories').set(as('teacher')).expect(403);
    await api().get('/api/sickbay/visits').set(as('teacher')).expect(403);
    await api().get('/api/feeding/summary?from=2026-10-01&to=2026-10-31').set(as('teacher')).expect(403);
  });

  it('a nurse cannot edit boarding, but can use the sick bay', async () => {
    await api().get('/api/boarding/dormitories').set(as('nurse')).expect(403);
    await api().put('/api/boarding/roll').set(as('nurse')).send({ date: '2026-10-05', entries: [] }).expect(403);
    await api().get('/api/sickbay/visits').set(as('nurse')).expect(200);
  });

  it('a warden can read the sick bay but not record a visit', async () => {
    await api().get('/api/sickbay/visits').set(as('warden')).expect(200);
    await api().post('/api/sickbay/visits').set(as('warden')).send({ learnerId: s3Learners[0].id, complaint: 'Cough' }).expect(403);
  });

  it('a transport officer cannot see feeding; a bursar cannot edit servings', async () => {
    await api().get('/api/feeding/summary?from=2026-10-01&to=2026-10-31').set(as('transport')).expect(403);
    await api().put('/api/feeding/servings').set(as('bursar')).send({ onDate: '2026-10-06', meal: 'lunch', platesPrepared: 10, platesServed: 5 }).expect(403);
    await api().get('/api/feeding/summary?from=2026-10-01&to=2026-10-31').set(as('bursar')).expect(200);
  });
});

describe('boarding', () => {
  let boys: string;
  let girls: string;
  let male: any[] = [];
  let female: any[] = [];
  let placeA: string;
  let placeB: string;
  let placeC: string;
  let placeF: string;
  let exeatF: string;
  let exeatC: string;
  let exeatA: string;

  it('the warden creates a boys and a girls dormitory', async () => {
    boys = (await api().post('/api/boarding/dormitories').set(as('warden')).send({ name: 'Boys Hall', sex: 'boys', capacity: 2 }).expect(201)).body.id;
    girls = (await api().post('/api/boarding/dormitories').set(as('warden')).send({ name: 'Girls Hall', sex: 'girls', capacity: 2 }).expect(201)).body.id;
  });

  it('a dormitory name is used once', async () => {
    await api().post('/api/boarding/dormitories').set(as('warden')).send({ name: 'Boys Hall', sex: 'boys', capacity: 5 }).expect(409);
  });

  it('lists the boarders still waiting for a bed', async () => {
    const res = await api().get(`/api/boarding/candidates?termId=${termId}`).set(as('warden')).expect(200);
    boardersFree = res.body;
    male = boardersFree.filter((l) => l.gender === 'male');
    female = boardersFree.filter((l) => l.gender === 'female');
    expect(male.length).toBeGreaterThanOrEqual(3);
    expect(female.length).toBeGreaterThanOrEqual(1);
  });

  it('a boy is not placed in a girls dormitory', async () => {
    await api().post('/api/boarding/places').set(as('warden')).send({ learnerId: male[0].id, dormitoryId: girls, termId, allocatedOn: '2026-08-24' }).expect(409);
  });

  it('allocates two boys to a dormitory of two, then refuses a third', async () => {
    placeA = (await api().post('/api/boarding/places').set(as('warden')).send({ learnerId: male[0].id, dormitoryId: boys, termId, allocatedOn: '2026-08-24' }).expect(201)).body.id;
    placeB = (await api().post('/api/boarding/places').set(as('warden')).send({ learnerId: male[1].id, dormitoryId: boys, termId, allocatedOn: '2026-08-24' }).expect(201)).body.id;
    await api().post('/api/boarding/places').set(as('warden')).send({ learnerId: male[2].id, dormitoryId: boys, termId, allocatedOn: '2026-08-24' }).expect(409);
  });

  it('a learner has one active bed per term', async () => {
    const res = await api().post('/api/boarding/places').set(as('warden')).send({ learnerId: male[0].id, dormitoryId: boys, termId, allocatedOn: '2026-08-24' });
    expect(res.status).toBe(409);
    expect(res.body.message).toMatch(/already has an active bed/);
  });

  it('refuses a learner who is not flagged as a boarder', async () => {
    const day = s3Learners.find((l) => !l.boarding);
    await api().post('/api/boarding/places').set(as('warden')).send({ learnerId: day.id, dormitoryId: boys, termId, allocatedOn: '2026-08-24' }).expect(400);
  });

  it('releases a bed, refusing a release date before the allocation', async () => {
    await api().post(`/api/boarding/places/${placeA}/release`).set(as('warden')).send({ releasedOn: '2026-08-01' }).expect(400);
    await api().post(`/api/boarding/places/${placeB}/release`).set(as('warden')).send({ releasedOn: '2026-10-30' }).expect(201);
    await api().post(`/api/boarding/places/${placeB}/release`).set(as('warden')).send({ releasedOn: '2026-10-31' }).expect(409);
  });

  it('a freed place takes another boy, and a girl goes to the girls dormitory', async () => {
    placeC = (await api().post('/api/boarding/places').set(as('warden')).send({ learnerId: male[2].id, dormitoryId: boys, termId, allocatedOn: '2026-08-24' }).expect(201)).body.id;
    placeF = (await api().post('/api/boarding/places').set(as('warden')).send({ learnerId: female[0].id, dormitoryId: girls, termId, allocatedOn: '2026-08-24' }).expect(201)).body.id;
  });

  it('lists active beds and the occupancy per dormitory', async () => {
    const places = (await api().get(`/api/boarding/places?termId=${termId}`).set(as('warden')).expect(200)).body;
    expect(places.map((p: any) => p.id)).toEqual(expect.arrayContaining([placeA, placeC, placeF]));
    expect(places.find((p: any) => p.id === placeB)).toBeUndefined();
    const dorms = (await api().get(`/api/boarding/dormitories?termId=${termId}`).set(as('warden')).expect(200)).body;
    expect(dorms.find((d: any) => d.id === boys).occupied).toBe(2);
  });

  it('the roll lists boarders on the date and refuses a non-boarder or a future date', async () => {
    const roll = (await api().get(`/api/boarding/roll?date=2026-10-05&termId=${termId}`).set(as('warden')).expect(200)).body;
    expect(roll.rows.map((r: any) => r.learnerId)).toEqual(expect.arrayContaining([male[0].id, male[1].id, male[2].id, female[0].id]));
    const day = s3Learners.find((l) => !l.boarding);
    await api().put('/api/boarding/roll').set(as('warden')).send({ date: '2026-10-05', termId, entries: [{ learnerId: day.id, status: 'present' }] }).expect(400);
    await api().put('/api/boarding/roll').set(as('warden')).send({ date: '2099-01-01', termId, entries: [{ learnerId: male[0].id, status: 'present' }] }).expect(400);
    await api().put('/api/boarding/roll').set(as('warden')).send({ date: '2026-10-05', termId, entries: [{ learnerId: male[0].id, status: 'present' }, { learnerId: male[0].id, status: 'absent' }] }).expect(400);
  });

  it('saves the roll for a date, and taking it again updates the marks', async () => {
    const body = { date: '2026-10-05', termId, entries: [{ learnerId: male[0].id, status: 'present' }, { learnerId: male[2].id, status: 'absent', note: 'Sick, in sick bay' }] };
    const first = (await api().put('/api/boarding/roll').set(as('warden')).send(body).expect(200)).body;
    expect(first.counts).toMatchObject({ total: 4, present: 1, absent: 1, notTaken: 2 });
    // Only the learner sent in this save changes. The earlier absent mark for male[2] stays, so two are absent now.
    const again = (await api().put('/api/boarding/roll').set(as('warden')).send({ ...body, entries: [{ learnerId: male[0].id, status: 'absent' }] }).expect(200)).body;
    expect(again.counts.absent).toBe(2);
    expect(again.rows.find((r: any) => r.learnerId === male[0].id).status).toBe('absent');
    await api().put('/api/boarding/roll').set(as('warden')).send({ ...body, entries: [{ learnerId: male[0].id, status: 'present' }] }).expect(200);
  });

  it('an exeat needs approval: a learner on one cannot be marked present, and only an approved exeat allows exeat', async () => {
    exeatF = (await api().post('/api/boarding/exeats').set(as('warden')).send({ learnerId: female[0].id, kind: 'exeat', fromOn: '2026-10-04', toOn: '2026-10-06', reason: 'Family visit' }).expect(201)).body.id;
    await api().post('/api/boarding/exeats').set(as('warden')).send({ learnerId: female[0].id, kind: 'leave_out', fromOn: '2026-10-05', toOn: '2026-10-07', reason: 'Overlap' }).expect(409);
    await api().put('/api/boarding/roll').set(as('warden')).send({ date: '2026-10-05', termId, entries: [{ learnerId: female[0].id, status: 'exeat' }] }).expect(409);
    await api().post(`/api/boarding/exeats/${exeatF}/approve`).set(as('warden')).expect(201);
    await api().put('/api/boarding/roll').set(as('warden')).send({ date: '2026-10-05', termId, entries: [{ learnerId: female[0].id, status: 'present' }] }).expect(409);
    await api().put('/api/boarding/roll').set(as('warden')).send({ date: '2026-10-05', termId, entries: [{ learnerId: female[0].id, status: 'exeat' }] }).expect(200);
    await api().put('/api/boarding/roll').set(as('warden')).send({ date: '2026-10-09', termId, entries: [{ learnerId: female[0].id, status: 'exeat' }] }).expect(409);
  });

  it('only the warden or the head teacher decides an exeat, even when another role is granted boarding.edit', async () => {
    exeatC = (await api().post('/api/boarding/exeats').set(as('warden')).send({ learnerId: male[2].id, kind: 'leave_out', fromOn: '2026-10-10', toOn: '2026-10-12', reason: 'Home visit' }).expect(201)).body.id;
    await api().put('/api/access/grants').set(as('head')).send({ changes: [{ roleCode: 'bursar', permission: 'boarding.edit', granted: true }] }).expect(200);
    const res = await api().post(`/api/boarding/exeats/${exeatC}/approve`).set(as('bursar'));
    expect(res.status).toBe(403);
    expect(res.body.message).toMatch(/warden or the head teacher/);
    await api().put('/api/access/grants').set(as('head')).send({ changes: [{ roleCode: 'bursar', permission: 'boarding.edit', granted: false }] }).expect(200);
  });

  it('the head teacher declines a request, and a decided request cannot be decided again', async () => {
    await api().post(`/api/boarding/exeats/${exeatC}/decline`).set(as('head')).expect(201);
    await api().post(`/api/boarding/exeats/${exeatC}/approve`).set(as('head')).expect(409);
    const rows = (await api().get('/api/boarding/exeats?status=declined').set(as('warden')).expect(200)).body;
    expect(rows.map((r: any) => r.id)).toContain(exeatC);
  });

  it('texts the parent of a decided exeat once, and refuses to text a pending one', async () => {
    exeatA = (await api().post('/api/boarding/exeats').set(as('warden')).send({ learnerId: male[0].id, kind: 'exeat', fromOn: '2026-10-20', toOn: '2026-10-21', reason: 'Medical check' }).expect(201)).body.id;
    await api().post(`/api/boarding/exeats/${exeatA}/notify`).set(as('warden')).expect(409);
    await api().post(`/api/boarding/exeats/${exeatF}/notify`).set(as('warden')).expect(201);
    const first = await queuedFor(`boarding-exeat:${exeatF}`);
    expect(first).toBeGreaterThanOrEqual(1);
    await api().post(`/api/boarding/exeats/${exeatF}/notify`).set(as('warden')).expect(201);
    expect(await queuedFor(`boarding-exeat:${exeatF}`)).toBe(first);
  });

  it('prints the roll, exports it, and shares it only for a role with boarding.share', async () => {
    await api().get('/api/boarding/roll/print?date=2026-10-05').set(as('warden')).expect(200).expect('Content-Type', /pdf/);
    await api().get('/api/boarding/roll/export.csv?from=2026-10-01&to=2026-10-31').set(as('warden')).expect(200).expect('Content-Type', /csv/);
    await api().post('/api/boarding/roll/share').set(as('warden')).send({ date: '2026-10-05', toRoles: ['head_teacher'], title: 'Boarding roll 5 Oct' }).expect(201);
    await api().post('/api/boarding/roll/share').set(as('teacher')).send({ date: '2026-10-05', toRoles: ['head_teacher'], title: 'Boarding roll 5 Oct' }).expect(403);
  });

  it('a storekeeper cannot text parents about an exeat', async () => {
    await api().post(`/api/boarding/exeats/${exeatF}/notify`).set(as('store')).expect(403);
  });
});

describe('sick bay', () => {
  let visit: string;
  const learner = () => s3Learners[0];

  it('a nurse records a visit with a temperature in Celsius', async () => {
    const res = await api().post('/api/sickbay/visits').set(as('nurse')).send({ learnerId: learner().id, visitedOn: '2026-10-05', complaint: 'Headache and fever', temperatureC: 37.5 }).expect(201);
    visit = res.body.id;
    expect(res.body).toMatchObject({ status: 'open', temperatureC: 37.5, learnerName: expect.any(String) });
  });

  it('a learner already in the sick bay cannot get a second open visit; a temperature out of range is refused', async () => {
    await api().post('/api/sickbay/visits').set(as('nurse')).send({ learnerId: learner().id, complaint: 'Cough' }).expect(409);
    await api().post('/api/sickbay/visits').set(as('nurse')).send({ learnerId: s3Learners[1].id, complaint: 'Cut', temperatureC: 12 }).expect(400);
  });

  it('the nurse updates the treatment, then discharges the learner', async () => {
    await api().patch(`/api/sickbay/visits/${visit}`).set(as('nurse')).send({ treatment: 'Paracetamol, rest' }).expect(200);
    const res = await api().post(`/api/sickbay/visits/${visit}/discharge`).set(as('nurse')).send({ outcome: 'returned_to_class', dischargedOn: '2026-10-05' }).expect(201);
    expect(res.body).toMatchObject({ status: 'discharged', outcome: 'returned_to_class' });
    await api().post(`/api/sickbay/visits/${visit}/discharge`).set(as('nurse')).send({ outcome: 'sent_home' }).expect(409);
    await api().post(`/api/sickbay/visits/${visit}/discharge`).set(as('nurse')).send({ outcome: 'unknown' }).expect(400);
  });

  it('the warden cannot record, export or share a visit; the teacher cannot read the list', async () => {
    await api().post(`/api/sickbay/visits/${visit}/share`).set(as('warden')).send({ toRoles: ['class_teacher'], title: 'Sick bay note' }).expect(403);
    await api().get('/api/sickbay/export.csv?from=2026-10-01&to=2026-10-31').set(as('warden')).expect(403);
    await api().get('/api/sickbay/visits').set(as('teacher')).expect(403);
  });

  it('texts the parent once without naming the complaint', async () => {
    await api().post(`/api/sickbay/visits/${visit}/notify`).set(as('nurse')).expect(201);
    expect(await queuedFor(`sickbay-visit:${visit}`)).toBeGreaterThanOrEqual(1);
    const body = (await ds.query('select body from messages where reference like $1 limit 1', [`sickbay-visit:${visit}%`]))[0].body;
    expect(body).not.toMatch(/Headache/);
  });

  it('shares one visit to other roles, exports, and prints the register', async () => {
    await api().post(`/api/sickbay/visits/${visit}/share`).set(as('nurse')).send({ toRoles: ['class_teacher'], title: 'Sick bay note' }).expect(201);
    const csv = await api().get('/api/sickbay/export.csv?from=2026-10-01&to=2026-10-31').set(as('nurse')).expect(200);
    expect(csv.text).toMatch(/visited_on,admission_no/);
    await api().get('/api/sickbay/register.pdf?from=2026-10-01&to=2026-10-31').set(as('nurse')).expect(200).expect('Content-Type', /pdf/);
    await api().get('/api/sickbay/export.csv?from=2026-10-31&to=2026-10-01').set(as('nurse')).expect(400);
  });

  it('every read of visits is logged, and the audit row never holds the complaint', async () => {
    const rows = (await api().get('/api/audit?table=sickbay_visits&limit=200').set(as('head')).expect(200)).body;
    expect(rows.some((r: any) => r.action === 'read')).toBe(true);
    expect(rows.some((r: any) => r.action === 'create')).toBe(true);
    expect(JSON.stringify(rows)).not.toMatch(/Headache/);
  });
});

describe('transport', () => {
  let route1: string;
  let route2: string;
  let stop1: string;
  let stop2Route2: string;
  let rider1: string;

  it('the transport officer creates a route and normalises the driver phone', async () => {
    const res = await api().post('/api/transport/routes').set(as('transport')).send({ name: 'Route North', vehicleReg: 'UAB 123A', driverName: 'Okello James', driverPhone: '0772123456', capacity: 2 }).expect(201);
    route1 = res.body.id;
    expect(res.body.driverPhone).toBe('+256772123456');
    await api().post('/api/transport/routes').set(as('transport')).send({ name: 'Route North', vehicleReg: 'UAB 999Z', driverName: 'Other', capacity: 4 }).expect(409);
    await api().post('/api/transport/routes').set(as('transport')).send({ name: 'Route Bad', vehicleReg: 'UAB 000', driverName: 'Other', driverPhone: '12345', capacity: 4 }).expect(400);
  });

  it('adds stops in order and refuses a duplicate stop name', async () => {
    stop1 = (await api().post(`/api/transport/routes/${route1}/stops`).set(as('transport')).send({ name: 'Ndejje Gate', sortOrder: 1, pickupTime: '06:30' }).expect(201)).body.id;
    await api().post(`/api/transport/routes/${route1}/stops`).set(as('transport')).send({ name: 'Kabuye', sortOrder: 2 }).expect(201);
    await api().post(`/api/transport/routes/${route1}/stops`).set(as('transport')).send({ name: 'Kabuye', sortOrder: 3 }).expect(409);
    await api().patch(`/api/transport/stops/${stop1}`).set(as('transport')).send({ pickupTime: '06:45' }).expect(200);
  });

  it('a second route has its own stop, which route one cannot use', async () => {
    route2 = (await api().post('/api/transport/routes').set(as('transport')).send({ name: 'Route South', vehicleReg: 'UAB 555S', driverName: 'Nakato Ruth', capacity: 5 }).expect(201)).body.id;
    stop2Route2 = (await api().post(`/api/transport/routes/${route2}/stops`).set(as('transport')).send({ name: 'Bweyogerere', sortOrder: 1 }).expect(201)).body.id;
    await api().post('/api/transport/riders').set(as('transport')).send({ learnerId: s3Learners[2].id, routeId: route1, stopId: stop2Route2, termId, fromOn: '2026-09-01' }).expect(400);
  });

  it('assigns riders up to capacity, and a freed seat takes another rider', async () => {
    rider1 = (await api().post('/api/transport/riders').set(as('transport')).send({ learnerId: s3Learners[1].id, routeId: route1, stopId: stop1, termId, fromOn: '2026-09-01' }).expect(201)).body.id;
    await api().post('/api/transport/riders').set(as('transport')).send({ learnerId: s3Learners[1].id, routeId: route1, stopId: stop1, termId, fromOn: '2026-09-01' }).expect(409);
    await api().post('/api/transport/riders').set(as('transport')).send({ learnerId: s3Learners[2].id, routeId: route1, stopId: stop1, termId, fromOn: '2026-09-01' }).expect(201);
    await api().post('/api/transport/riders').set(as('transport')).send({ learnerId: s3Learners[4].id, routeId: route1, stopId: stop1, termId, fromOn: '2026-09-01' }).expect(409);
    await api().post(`/api/transport/riders/${rider1}/release`).set(as('transport')).send({ releasedOn: '2026-08-01' }).expect(400);
    await api().post(`/api/transport/riders/${rider1}/release`).set(as('transport')).send({ releasedOn: '2026-10-30' }).expect(201);
    await api().post('/api/transport/riders').set(as('transport')).send({ learnerId: s3Learners[4].id, routeId: route1, stopId: stop1, termId, fromOn: '2026-11-02' }).expect(201);
  });

  it('shows riders per route and the seats used', async () => {
    const riders = (await api().get(`/api/transport/riders?routeId=${route1}&termId=${termId}`).set(as('transport')).expect(200)).body;
    expect(riders.length).toBe(2);
    const routes = (await api().get(`/api/transport/routes?termId=${termId}`).set(as('transport')).expect(200)).body;
    expect(routes.find((r: any) => r.id === route1).riders).toBe(2);
  });

  it('prints the manifest, exports riders, texts parents on the route, and shares it', async () => {
    await api().get(`/api/transport/routes/${route1}/manifest?termId=${termId}`).set(as('transport')).expect(200).expect('Content-Type', /pdf/);
    await api().get(`/api/transport/riders/export.csv?termId=${termId}`).set(as('transport')).expect(200).expect('Content-Type', /csv/);
    const sent = (await api().post(`/api/transport/routes/${route1}/notify`).set(as('transport')).send({ body: 'Bus leaves 15 minutes late today.' }).expect(201)).body;
    expect(sent.recipients).toBeGreaterThanOrEqual(1);
    await api().post(`/api/transport/routes/${route1}/share`).set(as('transport')).send({ toRoles: ['head_teacher'], title: 'Route North manifest' }).expect(201);
    await api().post(`/api/transport/routes/${route1}/share`).set(as('store')).send({ toRoles: ['head_teacher'], title: 'Route North manifest' }).expect(403);
  });

  it('a storekeeper cannot read the transport routes', async () => {
    await api().get('/api/transport/routes').set(as('store')).expect(403);
  });
});

describe('feeding', () => {
  it('the storekeeper sets the menu for a meal, and saves it again to update', async () => {
    await api().put('/api/feeding/menus').set(as('store')).send({ onDate: '2026-10-06', meal: 'lunch', description: 'Posho, beans and cabbage', costPerPlate: 3000 }).expect(200);
    const res = await api().put('/api/feeding/menus').set(as('store')).send({ onDate: '2026-10-06', meal: 'lunch', description: 'Rice, beans and cabbage', costPerPlate: 3000 }).expect(200);
    expect(res.body.description).toBe('Rice, beans and cabbage');
    await api().put('/api/feeding/menus').set(as('store')).send({ onDate: '2026-10-06', meal: 'supper', description: 'Matooke', costPerPlate: -5 }).expect(400);
  });

  it('records servings, refusing more served than prepared and a future date', async () => {
    await api().put('/api/feeding/servings').set(as('store')).send({ onDate: '2026-10-06', meal: 'lunch', platesPrepared: 300, platesServed: 280 }).expect(200);
    await api().put('/api/feeding/servings').set(as('store')).send({ onDate: '2026-10-06', meal: 'supper', platesPrepared: 10, platesServed: 11 }).expect(400);
    await api().put('/api/feeding/servings').set(as('store')).send({ onDate: '2099-01-01', meal: 'lunch', platesPrepared: 10, platesServed: 5 }).expect(400);
  });

  it('prices servings in whole shillings, and counts an unpriced meal as zero', async () => {
    await api().put('/api/feeding/servings').set(as('store')).send({ onDate: '2026-10-06', meal: 'breakfast', platesPrepared: 100, platesServed: 90 }).expect(200);
    const rows = (await api().get('/api/feeding/servings?from=2026-10-06&to=2026-10-06').set(as('store')).expect(200)).body;
    expect(rows.find((r: any) => r.meal === 'lunch').cost).toBe(840000);
    expect(rows.find((r: any) => r.meal === 'breakfast').cost).toBe(0);
    const s = (await api().get('/api/feeding/summary?from=2026-10-06&to=2026-10-06').set(as('bursar')).expect(200)).body;
    expect(s).toMatchObject({ days: 1, platesPrepared: 400, platesServed: 370, wasted: 30, cost: 840000, unpricedMeals: 1, averagePerPlate: 2270 });
  });

  it('exports, prints and shares the feeding figures; a bad range is refused', async () => {
    const csv = await api().get('/api/feeding/export.csv?from=2026-10-01&to=2026-10-31').set(as('store')).expect(200);
    expect(csv.text).toMatch(/plates_served/);
    await api().get('/api/feeding/report.pdf?from=2026-10-01&to=2026-10-31').set(as('store')).expect(200).expect('Content-Type', /pdf/);
    await api().get('/api/feeding/report.pdf?from=2026-10-01&to=2026-10-31').set(as('bursar')).expect(403);
    await api().post('/api/feeding/share').set(as('store')).send({ from: '2026-10-01', to: '2026-10-31', toRoles: ['bursar'], title: 'Feeding for October' }).expect(201);
    await api().get('/api/feeding/summary?from=2026-10-31&to=2026-10-01').set(as('store')).expect(400);
  });
});

describe('another school', () => {
  let otherToken: string;

  beforeAll(async () => {
    const other = await ds.getRepository(School).save(ds.getRepository(School).create({ name: 'Welfare Other School', emisNumber: null, settings: {} }));
    const actor: Actor = {
      userId: null as unknown as string,
      schoolId: other.id,
      name: 'setup',
      roles: ['head_teacher'],
      permissions: [...permissionsForRoles(resolveTable([]), ['head_teacher'])],
      ip: null,
    };
    await app.get(UsersService).create(actor, { email: 'head.other.welfare@xule.test', fullName: 'Other Head', password: PASSWORD, roles: ['head_teacher'] });
    await ds.getRepository(User).update({ email: 'head.other.welfare@xule.test' }, { mustChangePassword: false });
    otherToken = (await login('head.other.welfare@xule.test')).body.token;
  });

  it('sees no dormitories, visits, routes or servings from this school', async () => {
    const h = { authorization: `Bearer ${otherToken}` };
    expect((await api().get('/api/boarding/dormitories').set(h).expect(200)).body).toEqual([]);
    expect((await api().get('/api/sickbay/visits').set(h).expect(200)).body).toEqual([]);
    expect((await api().get('/api/transport/routes').set(h).expect(200)).body).toEqual([]);
    expect((await api().get('/api/feeding/servings?from=2026-10-01&to=2026-10-31').set(h).expect(200)).body).toEqual([]);
  });

  it('gets 404 on this school\u2019s dormitories, visits and routes', async () => {
    const h = { authorization: `Bearer ${otherToken}` };
    const dorm = (await api().get('/api/boarding/dormitories').set(as('warden'))).body[0].id;
    await api().patch(`/api/boarding/dormitories/${dorm}`).set(h).send({ capacity: 1 }).expect(404);
    const visit = (await api().get('/api/sickbay/visits').set(as('nurse'))).body[0].id;
    await api().get(`/api/sickbay/visits/${visit}`).set(h).expect(404);
    const route = (await api().get('/api/transport/routes').set(as('transport'))).body[0].id;
    await api().patch(`/api/transport/routes/${route}`).set(h).send({ capacity: 1 }).expect(404);
    await api().post(`/api/transport/routes/${route}/notify`).set(h).send({ body: 'Hello there.' }).expect(404);
  });
});

describe('audit trail', () => {
  it('writes an audit row for each create on the new modules', async () => {
    for (const table of ['dormitories', 'boarding_places', 'exeats', 'feeding_servings', 'transport_routes']) {
      const rows = (await api().get(`/api/audit?table=${table}&limit=200`).set(as('head')).expect(200)).body;
      expect(rows.some((r: any) => r.action === 'create' || r.action === 'approve')).toBe(true);
    }
  });
});
