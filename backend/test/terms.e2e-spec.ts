import 'reflect-metadata';
import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { createApp } from '../src/main';
import { config } from '../src/config';
import { seed, DEMO_PASSWORD } from '../src/seed/seed';

// Runs against the xule_test database (forced in setup-env.ts). The schema is rebuilt on every run.
// Covers: editing school setup, opening and closing years and terms, and fees in a closed term.

let app: INestApplication;
let ds: DataSource;
const T: Record<string, string> = {};
let S1: string;
let S3: string;
let currentTermId: string;
let currentTermName: string;
let currentTermStart: string;
let newYearId: string;
let newTermId: string;

const api = () => request(app.getHttpServer());
const as = (who: string) => ({ authorization: `Bearer ${T[who]}` });
const login = (email: string) => api().post('/api/auth/login').send({ email, password: DEMO_PASSWORD });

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
    bursar: 'bursar@sample.test',
    it: 'itadmin@sample.test',
    teacher: 'teacher@sample.test',
    class: 'class.s3@sample.test',
  };
  for (const [key, email] of Object.entries(logins)) {
    T[key] = (await login(email)).body.token;
  }

  const classes = (await api().get('/api/school/classes').set(as('dos'))).body;
  S1 = classes.find((c: any) => c.name === 'S.1A').id;
  S3 = classes.find((c: any) => c.name === 'S.3A').id;
  const current = (await api().get('/api/school/terms').set(as('dos'))).body.find((t: any) => t.isCurrent);
  currentTermId = current.id;
  currentTermName = current.name;
  currentTermStart = current.startsOn;
}, 180000);

afterAll(async () => {
  await app.close();
});

describe('opening and closing years and terms', () => {
  it('only the head teacher holds the close permission', async () => {
    await api().post(`/api/school/terms/${currentTermId}/close`).set(as('dos')).expect(403);
    await api().post(`/api/school/terms/${currentTermId}/close`).set(as('it')).expect(403);
    await api().post(`/api/school/terms/${currentTermId}/close`).set(as('bursar')).expect(403);
    await api().post(`/api/school/terms/${currentTermId}/close`).set(as('teacher')).expect(403);
  });

  it('the head teacher creates a year and term for testing', async () => {
    const year = await api()
      .post('/api/school/years')
      .set(as('head'))
      .send({ name: '2030', startsOn: '2030-01-01', endsOn: '2030-12-31' })
      .expect(201);
    newYearId = year.body.id;
    const term = await api()
      .post('/api/school/terms')
      .set(as('head'))
      .send({ yearId: newYearId, name: 'Term I', ordinal: 1, startsOn: '2030-01-15', endsOn: '2030-04-10' })
      .expect(201);
    newTermId = term.body.id;
  });

  it('a closed year refuses new terms and cannot reopen a term until the year is open', async () => {
    await api().post(`/api/school/years/${newYearId}/close`).set(as('head')).expect(201);
    await api()
      .post('/api/school/terms')
      .set(as('head'))
      .send({ yearId: newYearId, name: 'Term II', ordinal: 2, startsOn: '2030-05-01', endsOn: '2030-08-10' })
      .expect(400);
    await api().post(`/api/school/terms/${newTermId}/open`).set(as('head')).expect(400);
    await api().post(`/api/school/years/${newYearId}/open`).set(as('head')).expect(201);
    const opened = await api().post(`/api/school/terms/${newTermId}/open`).set(as('head')).expect(201);
    expect(opened.body.isClosed).toBe(false);
  });

  it('closing a year closes its terms; opening it leaves them closed', async () => {
    await api().post(`/api/school/years/${newYearId}/close`).set(as('head')).expect(201);
    let terms = (await api().get(`/api/school/terms?yearId=${newYearId}`).set(as('head'))).body;
    expect(terms.every((t: any) => t.isClosed)).toBe(true);
    await api().post(`/api/school/years/${newYearId}/open`).set(as('head')).expect(201);
    terms = (await api().get(`/api/school/terms?yearId=${newYearId}`).set(as('head'))).body;
    expect(terms.every((t: any) => t.isClosed)).toBe(true);
    await api().post(`/api/school/terms/${newTermId}/open`).set(as('head')).expect(201);
  });

  it('every open and close writes an audit row', async () => {
    const rows = await ds.query(`SELECT count(*)::int AS n FROM audit_logs WHERE action IN ('open', 'close') AND table_name = 'terms'`);
    expect(rows[0].n).toBeGreaterThanOrEqual(2);
  });
});

describe('a closed term', () => {
  it('locks attendance for a day inside it, then unlocks when opened again', async () => {
    // A past day inside the seeded current term, so the register is allowed when the term is open.
    const day = '2026-12-18';
    const learners = (await api().get(`/api/learners?classId=${S3}&pageSize=5`).set(as('dos'))).body.items;
    const body = { classId: S3, date: day, entries: [{ learnerId: learners[0].id, status: 'absent' }] };

    await api().post(`/api/school/terms/${currentTermId}/close`).set(as('head')).expect(201);
    await api().put('/api/attendance/register').set(as('class')).send(body).expect(409);

    await api().post(`/api/school/terms/${currentTermId}/open`).set(as('head')).expect(201);
    await api().put('/api/attendance/register').set(as('class')).send(body).expect(200);
  });

  it('still allows invoices and payments', async () => {
    // A fresh term in 2030 with fee structures for both classes.
    for (const [level, boarding] of [['S1', false], ['S1', true], ['S3', false], ['S3', true]] as const) {
      await api()
        .put('/api/fees/structures')
        .set(as('head'))
        .send({ termId: newTermId, level, boarding, items: [{ name: 'Tuition', amount: 150000 }] })
        .expect(200);
    }
    await api().post(`/api/school/terms/${newTermId}/close`).set(as('head')).expect(201);

    const generated = await api().post('/api/fees/invoices/generate').set(as('bursar')).send({ termId: newTermId, classId: S1 }).expect(201);
    expect(generated.body.created).toBeGreaterThan(0);
    expect(generated.body.message).toContain('Created');

    const invoices = (await api().get(`/api/fees/invoices?termId=${newTermId}&classId=${S1}`).set(as('bursar'))).body;
    const inv = invoices[0];
    await api()
      .post('/api/fees/payments')
      .set(as('bursar'))
      .send({ invoiceId: inv.id, amount: 50000, method: 'cash' })
      .expect(201);

    await api().post(`/api/school/terms/${newTermId}/open`).set(as('head')).expect(201);
  });
});

describe('invoice generation feedback', () => {
  it('says which fee structure is missing instead of reporting success', async () => {
    // A term in 2030 with no fee structure for S3 yet.
    const term = await api()
      .post('/api/school/terms')
      .set(as('head'))
      .send({ yearId: newYearId, name: 'Term III', ordinal: 3, startsOn: '2030-09-01', endsOn: '2030-12-10' })
      .expect(201);
    const res = await api().post('/api/fees/invoices/generate').set(as('bursar')).send({ termId: term.body.id, classId: S3 }).expect(400);
    expect(res.body.message).toContain('fee structure');
    expect(res.body.message).toContain('Term III');
  });

  it('a second run reports that the invoices already exist', async () => {
    const res = await api().post('/api/fees/invoices/generate').set(as('bursar')).send({ termId: newTermId, classId: S1 }).expect(201);
    expect(res.body.created).toBe(0);
    expect(res.body.message).toContain('already had one');
  });
});

describe('editing school setup', () => {
  it('edits a year, a term and a learning area', async () => {
    await api().patch(`/api/school/years/${newYearId}`).set(as('head')).send({ name: '2030/2031' }).expect(200);
    await api().patch(`/api/school/terms/${newTermId}`).set(as('head')).send({ name: 'Term One', endsOn: '2030-04-20' }).expect(200);
    const areas = (await api().get('/api/school/learning-areas').set(as('head'))).body;
    const area = areas[0];
    const updated = await api()
      .patch(`/api/school/learning-areas/${area.id}`)
      .set(as('head'))
      .send({ name: `${area.name} (renamed)`, levels: null })
      .expect(200);
    expect(updated.body.name).toContain('renamed');
  });

  it('edits a class level and stream', async () => {
    const res = await api().patch(`/api/school/classes/${S1}`).set(as('head')).send({ level: 'S1', stream: 'B' }).expect(200);
    expect(res.body.stream).toBe('B');
  });

  it('refuses a term that falls outside its year, and a duplicate position', async () => {
    await api().patch(`/api/school/terms/${newTermId}`).set(as('head')).send({ endsOn: '2031-02-01' }).expect(400);
    await api().patch(`/api/school/terms/${newTermId}`).set(as('head')).send({ ordinal: 3 }).expect(409);
  });

  it('refuses a duplicate class name', async () => {
    await api().patch(`/api/school/classes/${S3}`).set(as('head')).send({ name: 'S.1A' }).expect(409);
  });

  it('keeps the setup read-only for roles without the edit permission', async () => {
    await api().patch(`/api/school/years/${newYearId}`).set(as('teacher')).send({ name: '2030' }).expect(403);
    await api().patch(`/api/school/learning-areas/${newYearId}`).set(as('bursar')).send({ name: 'x' }).expect(403);
  });
});
