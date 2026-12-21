import 'reflect-metadata';
import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { createApp } from '../src/main';
import { config } from '../src/config';
import { seed, DEMO_PASSWORD } from '../src/seed/seed';
import { PlatformBootstrap } from '../src/modules/platform/platform.bootstrap';
import { kampalaToday } from '../src/modules/billing/billing.rules';

// Runs against the xule_test database (forced in setup-env.ts). The schema is rebuilt on every run.

const OWNER_EMAIL = 'owner.test@papillon.example';
const OWNER_PASSWORD = 'owner-test-password-1';
const NEW_SCHOOL = 'Kampala Model Primary';
const NEW_ADMIN_EMAIL = 'Head.Kmp@Example.test';
const CHOSEN_PASSWORD = 'Chosen-pass-2027';

let app: INestApplication;
let ds: DataSource;
let demoSchoolId: string;
let newSchoolId: string;
let newSignupCode: string;
let tempPassword: string;
const T: Record<string, string> = {};

const api = () => request(app.getHttpServer());
const as = (who: string) => ({ authorization: `Bearer ${T[who]}` });
const schoolLogin = (email: string, password: string) => api().post('/api/auth/login').send({ email, password });
const platformLogin = (email: string, password: string) => api().post('/api/platform/login').send({ email, password });
const passwordIn = (message: string) => (message.match(/Temporary password: (\S+)/) || [])[1];

beforeAll(async () => {
  const reset = new DataSource({ type: 'postgres', ...config.db, entities: [] });
  await reset.initialize();
  await reset.query('DROP SCHEMA IF EXISTS public CASCADE; CREATE SCHEMA public;');
  await reset.destroy();

  app = await createApp();
  await app.init();
  ds = app.get(DataSource);
  await seed(app);
  demoSchoolId = (await ds.query("SELECT id FROM schools WHERE name = 'Sample School'"))[0].id;
});

afterAll(async () => {
  await app.close();
});

describe('application admin', () => {
  it('signs in with the configured account and refuses a wrong password', async () => {
    const ok = await platformLogin(OWNER_EMAIL, OWNER_PASSWORD);
    expect(ok.status).toBe(201);
    T.owner = ok.body.token;
    expect((await platformLogin(OWNER_EMAIL, 'wrong-password-here')).status).toBe(401);
  });

  it('keeps school accounts and the application admin apart', async () => {
    const head = await schoolLogin('head@sample.test', DEMO_PASSWORD);
    T.head = head.body.token;
    expect((await api().get('/api/platform/schools').set(as('head'))).status).toBe(403);
    expect((await api().get('/api/learners').set(as('owner'))).status).toBe(401);
    expect((await api().get('/api/platform/me')).status).toBe(401);
    expect((await api().get('/api/platform/me').set(as('owner'))).body.email).toBe(OWNER_EMAIL);
  });

  it('lists schools, and the demo school has no admin account recorded', async () => {
    const res = await api().get('/api/platform/schools').set(as('owner'));
    expect(res.status).toBe(200);
    const demo = res.body.find((s: { name: string }) => s.name === 'Sample School');
    expect(demo).toBeDefined();
    expect(demo.admin).toBeNull();
  });

  it('registers a school and returns one handover message', async () => {
    const res = await api().post('/api/platform/schools').set(as('owner')).send({
      schoolName: NEW_SCHOOL,
      adminName: 'Sarah Nakato',
      adminEmail: NEW_ADMIN_EMAIL,
      adminPhone: '0772 123 456',
      address: 'Plot 4, Bukoto',
      schoolPhone: '+256 414 000 111',
      emisNumber: 'EM-1234',
      planAmount: 150000,
      cycleMonths: 3,
      startsOn: kampalaToday(),
    });
    expect(res.status).toBe(201);
    newSchoolId = res.body.school.id;
    newSignupCode = res.body.school.signupCode;
    expect(newSignupCode).toMatch(/^[A-Z2-9]{4}-[A-Z2-9]{4}$/);

    tempPassword = passwordIn(res.body.handover.message);
    expect(tempPassword).toMatch(/^[A-Za-z2-9]{4}-[A-Za-z2-9]{4}-[A-Za-z2-9]{4}$/);

    const msg: string = res.body.handover.message;
    expect(msg).toContain('Sign in: https://papillon.example.test/');
    expect(msg).toContain('Email: head.kmp@example.test');
    expect(msg).toContain(newSignupCode);
    expect(res.body.handover.subject).toBe(`Your Papillon Xule account for ${NEW_SCHOOL}`);
    expect(res.body.handover.whatsappPhone).toBe('+256772123456');
    expect(res.body.admin.email).toBe('head.kmp@example.test');
  });

  it('refuses a school name or admin email that is already registered', async () => {
    const sameName = await api().post('/api/platform/schools').set(as('owner')).send({
      schoolName: 'kampala model primary',
      adminName: 'Another Person',
      adminEmail: 'another.one@example.test',
      planAmount: 150000,
      cycleMonths: 3,
      startsOn: kampalaToday(),
    });
    expect(sameName.status).toBe(409);

    const sameEmail = await api().post('/api/platform/schools').set(as('owner')).send({
      schoolName: 'A Different School',
      adminName: 'Another Person',
      adminEmail: 'head@sample.test',
      planAmount: 150000,
      cycleMonths: 3,
      startsOn: kampalaToday(),
    });
    expect(sameEmail.status).toBe(409);
  });

  it('the new head teacher must choose a password before using the app', async () => {
    const login = await schoolLogin(NEW_ADMIN_EMAIL, tempPassword);
    expect(login.status).toBe(201);
    expect(login.body.mustChangePassword).toBe(true);
    T.newHead = login.body.token;

    const blocked = await api().get('/api/learners').set(as('newHead'));
    expect(blocked.status).toBe(403);
    expect(blocked.body.message).toMatch(/Choose a new password/);

    const me = await api().get('/api/auth/me').set(as('newHead'));
    expect(me.status).toBe(200);
    expect(me.body.mustChangePassword).toBe(true);

    const wrong = await api()
      .post('/api/auth/change-password')
      .set(as('newHead'))
      .send({ currentPassword: 'not-the-temporary-one', newPassword: CHOSEN_PASSWORD });
    expect(wrong.status).toBe(400);

    const changed = await api()
      .post('/api/auth/change-password')
      .set(as('newHead'))
      .send({ currentPassword: tempPassword, newPassword: CHOSEN_PASSWORD });
    expect(changed.status).toBe(201);
    expect(typeof changed.body.token).toBe('string');
    T.newHead = changed.body.token;

    const open = await api().get('/api/learners').set(as('newHead'));
    expect(open.status).toBe(200);
    // The new school has no learners. The demo school's learners are not visible to it.
    expect(open.body.total).toBe(0);
  });

  it('the temporary password stops working once changed', async () => {
    expect((await schoolLogin(NEW_ADMIN_EMAIL, tempPassword)).status).toBe(401);
    const login = await schoolLogin(NEW_ADMIN_EMAIL, CHOSEN_PASSWORD);
    expect(login.status).toBe(201);
    expect(login.body.mustChangePassword).toBe(false);
  });

  it('the demo head teacher still sees the demo school', async () => {
    const res = await api().get('/api/learners').set(as('head'));
    expect(res.status).toBe(200);
    expect(res.body.total).toBeGreaterThan(0);
  });

  it('the school sign-up code works for the new school', async () => {
    const res = await api().post('/api/auth/signup').send({
      schoolCode: newSignupCode,
      fullName: 'Teacher Kmp',
      email: 'teacher.kmp@example.test',
      password: 'teacher-pass-1',
      requestedRole: 'teacher',
    });
    expect(res.status).toBe(201);
  });

  it('resets the admin password: the old one stops working and the new one must be changed', async () => {
    const res = await api().post(`/api/platform/schools/${newSchoolId}/admin-password`).set(as('owner'));
    expect(res.status).toBe(201);
    const fresh = passwordIn(res.body.handover.message);
    expect(fresh).toBeTruthy();
    expect(fresh).not.toBe(CHOSEN_PASSWORD);

    expect((await schoolLogin(NEW_ADMIN_EMAIL, CHOSEN_PASSWORD)).status).toBe(401);
    const login = await schoolLogin(NEW_ADMIN_EMAIL, fresh);
    expect(login.status).toBe(201);
    expect(login.body.mustChangePassword).toBe(true);
  });

  it('refuses a reset for a school with no admin account, an unknown school, and a bad id', async () => {
    expect((await api().post(`/api/platform/schools/${demoSchoolId}/admin-password`).set(as('owner'))).status).toBe(404);
    const unknown = '00000000-0000-4000-8000-000000000000';
    expect((await api().post(`/api/platform/schools/${unknown}/admin-password`).set(as('owner'))).status).toBe(404);
    expect((await api().post('/api/platform/schools/not-a-uuid/admin-password').set(as('owner'))).status).toBe(400);
  });

  it('stores only a hash of the password and audits the new school', async () => {
    const rows = await ds.query('SELECT password_hash FROM users WHERE email = $1', [NEW_ADMIN_EMAIL.toLowerCase()]);
    expect(rows[0].password_hash.startsWith('$2')).toBe(true);
    expect(rows[0].password_hash).not.toContain(tempPassword);

    const audit = await ds.query(
      "SELECT count(*)::int AS n FROM audit_logs WHERE table_name = 'schools' AND action = 'create' AND record_id = $1",
      [newSchoolId],
    );
    expect(audit[0].n).toBe(1);
  });

  it('setting up the application admin again changes nothing', async () => {
    await app.get(PlatformBootstrap).onApplicationBootstrap();
    expect((await platformLogin(OWNER_EMAIL, OWNER_PASSWORD)).status).toBe(201);
  });
});
