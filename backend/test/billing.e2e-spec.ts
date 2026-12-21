import 'reflect-metadata';
import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { createApp } from '../src/main';
import { config } from '../src/config';
import { seed, DEMO_PASSWORD } from '../src/seed/seed';
import { addDays, kampalaToday } from '../src/modules/billing/billing.rules';

// Runs against the xule_test database (forced in setup-env.ts). The schema is rebuilt on every run.
// The application admin bills each school. Printing and exports stop once the balance is past the
// 30-day allowance, and return as soon as it is cleared. Marks and fee postings carry on throughout.

const OWNER_EMAIL = 'owner.test@papillon.example';
const OWNER_PASSWORD = 'owner-test-password-1';
const UNKNOWN_ID = '00000000-0000-4000-8000-000000000000';
// Forty days ago: the first monthly invoice is 40 days overdue, the second 10 days overdue.
// Both invoices are owed (UGX 100,000 each), so the balance is UGX 200,000 and the school is frozen.
const STARTS_ON = addDays(kampalaToday(), -40);

let app: INestApplication;
let schoolId: string;
let secondSchoolId: string;
let S1: string;
let S3: string;
let termId: string;
let s1Learners: any[] = [];
let openS1Id: string;
let invoices: any[] = [];
const T: Record<string, string> = {};

const api = () => request(app.getHttpServer());
const as = (who: string) => ({ authorization: `Bearer ${T[who]}` });
const login = (email: string, password = DEMO_PASSWORD) => api().post('/api/auth/login').send({ email, password });
const at = (path: string) => `/api/platform/schools/${schoolId}${path}`;
const status = async (who = 'head') => (await api().get('/api/billing/status').set(as(who))).body;
const plan = () => ({ planAmount: 100000, cycleMonths: 1, startsOn: STARTS_ON });

beforeAll(async () => {
  const reset = new DataSource({ type: 'postgres', ...config.db, entities: [] });
  await reset.initialize();
  await reset.query('DROP SCHEMA IF EXISTS public CASCADE; CREATE SCHEMA public;');
  await reset.destroy();

  app = await createApp();
  await app.init();
  const seeded = await seed(app);
  schoolId = seeded.schoolId!;

  T.owner = (await api().post('/api/platform/login').send({ email: OWNER_EMAIL, password: OWNER_PASSWORD })).body.token;
  const logins: Record<string, string> = {
    head: 'head@sample.test',
    dos: 'dos@sample.test',
    teacher: 'teacher@sample.test',
    bursar: 'bursar@sample.test',
    registrar: 'registrar@sample.test',
  };
  for (const [key, email] of Object.entries(logins)) {
    T[key] = (await login(email)).body.token;
  }

  const classes = (await api().get('/api/school/classes').set(as('dos'))).body;
  S1 = classes.find((c: any) => c.name === 'S.1A').id;
  S3 = classes.find((c: any) => c.name === 'S.3A').id;
  termId = (await api().get('/api/school/terms').set(as('dos'))).body.find((t: any) => t.isCurrent).id;
  invoices = (await api().get(`/api/fees/invoices?termId=${termId}&classId=${S3}`).set(as('bursar'))).body;
  s1Learners = (await api().get(`/api/learners?classId=${S1}&pageSize=200`).set(as('dos'))).body.items;
  openS1Id = (await api().get(`/api/assessments?classId=${S1}`).set(as('dos'))).body.find((a: any) => a.title === 'Mid-term test').id;
}, 180000);

afterAll(async () => {
  await app.close();
});

describe('before a plan is set', () => {
  it('a school with no subscription is never restricted', async () => {
    expect((await status()).state).toBe('not_billed');
    await api().get('/api/learners/export.csv').set(as('registrar')).expect(200);
  });

  it('a payment cannot be recorded before the plan is set', async () => {
    await api().post(at('/payments')).set(as('owner')).send({ amount: 1000, method: 'cash' }).expect(400);
  });

  it('school staff cannot set the plan or record payments', async () => {
    await api().put(at('/subscription')).set(as('head')).send(plan()).expect(403);
    await api().post(at('/payments')).set(as('head')).send({ amount: 1000, method: 'cash' }).expect(403);
  });

  it('the plan needs a cycle of 1, 3 or 12 months and a real start date', async () => {
    await api().put(at('/subscription')).set(as('owner')).send({ ...plan(), cycleMonths: 2 }).expect(400);
    await api().put(at('/subscription')).set(as('owner')).send({ ...plan(), startsOn: 'not-a-date' }).expect(400);
  });
});

describe('setting the plan', () => {
  it('a monthly plan that started 40 days ago is frozen at once, with the balance owed', async () => {
    const res = await api().put(at('/subscription')).set(as('owner')).send(plan()).expect(200);
    expect(res.body.state).toBe('frozen');
    expect(res.body.balance).toBe(200000);
    expect(res.body.oldestDueOn).toBe(STARTS_ON);
    expect(res.body.graceEnds).toBe(addDays(STARTS_ON, 30));
    expect(res.body.daysLeft).toBe(0);
  });

  it('the start date cannot change once an invoice exists', async () => {
    await api().put(at('/subscription')).set(as('owner')).send({ ...plan(), startsOn: addDays(STARTS_ON, -1) }).expect(400);
  });

  it('staff see that the school is frozen, but only people who can see fees see the amount owed', async () => {
    const teacher = (await api().get('/api/billing/status').set(as('teacher'))).body;
    expect(teacher.state).toBe('frozen');
    expect(teacher.balance).toBeUndefined();
    expect((await status('bursar')).balance).toBe(200000);
    expect((await status('head')).balance).toBe(200000);
  });

  it('a plan change applies from the next invoice; invoices already issued keep their amount', async () => {
    const up = await api().put(at('/subscription')).set(as('owner')).send({ ...plan(), planAmount: 120000 }).expect(200);
    expect(up.body.planAmount).toBe(120000);
    expect(up.body.balance).toBe(200000);
    await api().put(at('/subscription')).set(as('owner')).send(plan()).expect(200);
  });
});

describe('frozen: what stops and what carries on', () => {
  it('printing and exports are refused with 402 and the reason is given', async () => {
    const res = await api().get('/api/learners/export.csv').set(as('registrar'));
    expect(res.status).toBe(402);
    expect(res.body.message).toMatch(/paused/);
  });

  it('a report card will not print', async () => {
    const card = (await api().get(`/api/results/cards?classId=${S3}`).set(as('dos'))).body[0];
    await api().get(`/api/results/cards/${card.id}/pdf`).set(as('head')).expect(402);
  });

  it('a fee receipt will not print', async () => {
    const payment = (await api().get('/api/fees/payments').set(as('bursar'))).body[0];
    await api().get(`/api/fees/payments/${payment.id}/receipt`).set(as('bursar')).expect(402);
  });

  it('a teacher can still enter marks', async () => {
    await api()
      .put(`/api/assessments/${openS1Id}/marks`)
      .set(as('teacher'))
      .send({ entries: [{ learnerId: s1Learners[0].id, score: 25 }] })
      .expect(200);
  });

  it('fees can still be posted and payments recorded', async () => {
    const inv = invoices.find((i) => i.amountDue - i.amountPaid > 1000);
    await api().post('/api/fees/payments').set(as('bursar')).send({ invoiceId: inv.id, amount: 1000, method: 'cash' }).expect(201);
  });

  it('fee invoices hold back the balance and the status', async () => {
    const rows = (await api().get(`/api/fees/invoices?termId=${termId}&classId=${S3}`).set(as('bursar'))).body;
    expect(rows.length).toBeGreaterThan(0);
    for (const r of rows) {
      expect(r.balance).toBeNull();
      expect(r.status).toBe('held');
      expect(r.balanceHeld).toBe(true);
    }
  });

  it('report cards are still listed, but their marks and position are held back', async () => {
    const cards = (await api().get(`/api/results/cards?classId=${S3}`).set(as('dos'))).body;
    expect(cards.length).toBeGreaterThan(0);
    for (const c of cards) {
      expect(c.resultsHeld).toBe(true);
      expect(c.overallPercent).toBeNull();
      expect(c.lines).toEqual([]);
    }
  });
});

describe('the owner gives more time', () => {
  it('an extension to a later day puts the school in grace, where printing works again', async () => {
    const res = await api().put(at('/grace')).set(as('owner')).send({ until: addDays(kampalaToday(), 5) }).expect(200);
    expect(res.body.state).toBe('grace');
    expect(res.body.daysLeft).toBe(5);
    await api().get('/api/learners/export.csv').set(as('registrar')).expect(200);
    const rows = (await api().get(`/api/fees/invoices?termId=${termId}&classId=${S3}`).set(as('bursar'))).body;
    expect(rows.every((r: any) => r.balance !== null)).toBe(true);
    const cards = (await api().get(`/api/results/cards?classId=${S3}`).set(as('dos'))).body;
    expect(cards.some((c: any) => c.resultsHeld === true)).toBe(false);
  });

  it('an extension cannot end before today', async () => {
    await api().put(at('/grace')).set(as('owner')).send({ until: addDays(kampalaToday(), -1) }).expect(400);
  });

  it('taking the extension away puts the school back to frozen', async () => {
    const res = await api().put(at('/grace')).set(as('owner')).send({ until: null }).expect(200);
    expect(res.body.state).toBe('frozen');
    await api().get('/api/learners/export.csv').set(as('registrar')).expect(402);
  });
});

describe('payments', () => {
  it('a payment cannot be more than the balance', async () => {
    const res = await api().post(at('/payments')).set(as('owner')).send({ amount: 200001, method: 'cash' }).expect(400);
    expect(res.body.message).toMatch(/more than the balance/);
  });

  it('bank slips and mobile money need a reference, and a payment cannot be dated in the future', async () => {
    await api().post(at('/payments')).set(as('owner')).send({ amount: 1000, method: 'bank_slip' }).expect(400);
    await api().post(at('/payments')).set(as('owner')).send({ amount: 1000, method: 'mtn_momo' }).expect(400);
    await api()
      .post(at('/payments'))
      .set(as('owner'))
      .send({ amount: 1000, method: 'cash', paidOn: addDays(kampalaToday(), 1) })
      .expect(400);
  });

  it('a part payment is applied to the oldest invoice, and the school stays frozen with the rest owed', async () => {
    const res = await api().post(at('/payments')).set(as('owner')).send({ amount: 50000, method: 'cash', note: 'First part' }).expect(201);
    expect(res.body.duplicate).toBe(false);
    expect(res.body.payment.amount).toBe(50000);
    const s = await status();
    expect(s.state).toBe('frozen');
    expect(s.balance).toBe(150000);
  });

  it('a repeated reference is recorded once', async () => {
    const body = { amount: 10000, method: 'mtn_momo', reference: 'MP-TEST-0001' };
    const first = await api().post(at('/payments')).set(as('owner')).send(body).expect(201);
    expect(first.body.duplicate).toBe(false);
    const again = await api().post(at('/payments')).set(as('owner')).send(body).expect(201);
    expect(again.body.duplicate).toBe(true);
    expect(again.body.payment.id).toBe(first.body.payment.id);
    expect((await status()).balance).toBe(140000);
  });

  it('the payment that clears the balance returns the school to paid at once', async () => {
    const owed = (await status()).balance;
    expect(owed).toBe(140000);
    const res = await api()
      .post(at('/payments'))
      .set(as('owner'))
      .send({ amount: owed, method: 'airtel_money', reference: 'AM-TEST-0002' })
      .expect(201);
    expect(res.body.duplicate).toBe(false);
    const s = await status();
    expect(s.state).toBe('paid');
    expect(s.balance).toBe(0);
    expect(s.oldestDueOn).toBeNull();
  });

  it('nothing more can be paid once the balance is clear', async () => {
    const res = await api().post(at('/payments')).set(as('owner')).send({ amount: 1000, method: 'cash' }).expect(400);
    expect(res.body.message).toMatch(/Nothing is owed/);
  });
});

describe('after the balance is cleared', () => {
  it('printing, receipts and report cards come back, and the balances are shown again', async () => {
    await api().get('/api/learners/export.csv').set(as('registrar')).expect(200);

    const card = (await api().get(`/api/results/cards?classId=${S3}`).set(as('dos'))).body[0];
    const pdf = await api().get(`/api/results/cards/${card.id}/pdf`).set(as('head')).expect(200);
    expect(pdf.headers['content-type']).toMatch(/application\/pdf/);

    const payment = (await api().get('/api/fees/payments').set(as('bursar'))).body[0];
    await api().get(`/api/fees/payments/${payment.id}/receipt`).set(as('bursar')).expect(200);

    const rows = (await api().get(`/api/fees/invoices?termId=${termId}&classId=${S3}`).set(as('bursar'))).body;
    expect(rows.every((r: any) => typeof r.balance === 'number')).toBe(true);
    expect(rows.some((r: any) => r.status === 'held')).toBe(false);

    const cards = (await api().get(`/api/results/cards?classId=${S3}`).set(as('dos'))).body;
    expect(cards.some((c: any) => c.resultsHeld === true)).toBe(false);
    expect(cards[0].lines.length).toBeGreaterThan(0);
  });
});

describe('owner tools', () => {
  it('a note is kept with the school and shows in its record', async () => {
    const note = await api().post(at('/notes')).set(as('owner')).send({ body: '  Head called about Term 3 fees  ' }).expect(201);
    expect(note.body.body).toBe('Head called about Term 3 fees');
    const detail = (await api().get(at('')).set(as('owner'))).body;
    expect(detail.notes[0].body).toBe('Head called about Term 3 fees');
    expect(detail.notes[0].authorName).toBeTruthy();
  });

  it('an empty note is refused', async () => {
    await api().post(at('/notes')).set(as('owner')).send({ body: '' }).expect(400);
  });

  it('the school record shows the plan, the payments, the invoices and recent activity', async () => {
    const detail = (await api().get(at('')).set(as('owner'))).body;
    expect(detail.school.name).toBe('Sample School');
    expect(detail.billing.status.state).toBe('paid');
    expect(detail.billing.payments.length).toBe(3);
    expect(detail.billing.invoices.length).toBe(2);
    expect(detail.billing.invoices.every((i: any) => i.balance === 0)).toBe(true);
    expect(detail.activity.map((a: any) => a.action)).toContain('pay');
  });

  it('a second school is registered, so the name check can be tested', async () => {
    const res = await api()
      .post('/api/platform/schools')
      .set(as('owner'))
      .send({
        schoolName: 'Second Campus',
        adminName: 'Second Head',
        adminEmail: 'head.second@example.test',
        planAmount: 100000,
        cycleMonths: 1,
        startsOn: kampalaToday(),
      })
      .expect(201);
    secondSchoolId = res.body.school.id;
    expect(secondSchoolId).toBeTruthy();
  });

  it('renaming a school to a name in use is refused; other details can be changed and cleared', async () => {
    await api().patch(at('')).set(as('owner')).send({ schoolName: 'Second Campus' }).expect(409);
    const edited = await api().patch(at('')).set(as('owner')).send({ address: 'Plot 9, Kampala', emisNumber: null }).expect(200);
    expect(edited.body.school.address).toBe('Plot 9, Kampala');
    expect(edited.body.school.emisNumber).toBeNull();
  });

  it('a school that does not exist, or a bad id, is refused', async () => {
    await api().put(`/api/platform/schools/${UNKNOWN_ID}/grace`).set(as('owner')).send({ until: null }).expect(404);
    await api().post(`/api/platform/schools/${UNKNOWN_ID}/payments`).set(as('owner')).send({ amount: 1000, method: 'cash' }).expect(404);
    await api().post('/api/platform/schools/not-a-uuid/payments').set(as('owner')).send({ amount: 1000, method: 'cash' }).expect(400);
  });
});
