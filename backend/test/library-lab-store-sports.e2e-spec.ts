import 'reflect-metadata';
import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { createApp } from '../src/main';
import { config } from '../src/config';
import { seed, DEMO_PASSWORD } from '../src/seed/seed';
import { UsersService } from '../src/modules/users/users.service';
import { User } from '../src/modules/users/user.entities';
import { School } from '../src/modules/school/school.entities';
import { Guardian, Learner } from '../src/modules/learners/learner.entities';
import { Actor } from '../src/common/decorators';
import { permissionsForRoles, resolveTable } from '../src/common/permissions';

// Library, lab, store and sports. Runs against TEST_DB_NAME (xule_ops for this build). The schema is rebuilt on every run.
// Accounts created here use a test-only password, and the seeded accounts are looked up by role, not typed in.
const TEST_PASSWORD = 'module-check-pass-1';
const NIL_UUID = '00000000-0000-4000-8000-000000000000';

let app: INestApplication;
let ds: DataSource;
let schoolId: string;
let otherSchoolId: string;
const T: Record<string, string> = {};
let learners: any[] = [];
let classId: string;

const api = () => request(app.getHttpServer());
const as = (who: string) => ({ authorization: `Bearer ${T[who]}` });
const login = (email: string, password: string) => api().post('/api/auth/login').send({ email, password });
const iso = (d: Date) => d.toISOString().slice(0, 10);
const inDays = (n: number) => iso(new Date(Date.now() + n * 86_400_000));
const headActor = (sid: string): Actor => ({
  userId: null as unknown as string,
  schoolId: sid,
  name: 'test',
  roles: ['head_teacher'],
  permissions: [...permissionsForRoles(resolveTable([]), ['head_teacher'])],
  ip: null,
});

// Creates a staff account in the main school and returns its sign-in token. The account is ready to use.
async function staffToken(email: string, fullName: string, role: string): Promise<string> {
  await app.get(UsersService).create(headActor(schoolId), { email, fullName, password: TEST_PASSWORD, roles: [role] });
  await ds.getRepository(User).update({ email }, { mustChangePassword: false });
  return (await login(email, TEST_PASSWORD)).body.token;
}

async function countRows(sql: string, params: unknown[]): Promise<number> {
  const rows = await ds.query(sql, params);
  return Number(rows[0].n);
}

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
  const emailFor = (role: string) => seeded.accounts!.find((a) => a.role === role)!.email;
  for (const role of ['head_teacher', 'nurse']) T[role] = (await login(emailFor(role), DEMO_PASSWORD)).body.token;

  classId = (await api().get('/api/school/classes').set(as('head_teacher'))).body[0].id;
  learners = (await api().get('/api/learners?pageSize=200').set(as('head_teacher'))).body.items.filter((l: any) => l.status === 'active');

  // Three learners get a guardian with a phone, so SMS can be queued and counted.
  const guardians = ds.getRepository(Guardian);
  for (const [i, l] of learners.slice(0, 3).entries()) {
    await guardians.save(
      guardians.create({ schoolId, learnerId: l.id, name: `Guardian ${i + 1}`, relationship: 'Parent', phone: `+25670000000${i + 1}`, email: null, isPrimary: true, receivesSms: true }),
    );
  }

  T.librarian = await staffToken('librarian.check@module-test.example', 'Librarian Check', 'librarian');
  T.storekeeper = await staffToken('storekeeper.check@module-test.example', 'Storekeeper Check', 'storekeeper');
  T.lab = await staffToken('lab.check@module-test.example', 'Lab Check', 'lab_technician');
  T.sports = await staffToken('sports.check@module-test.example', 'Sports Check', 'sports_master');

  // A second school with its own head teacher, to prove tenant isolation.
  const other = await ds.getRepository(School).save(ds.getRepository(School).create({ name: 'Other School', emisNumber: null, settings: {} }));
  otherSchoolId = other.id;
  await app.get(UsersService).create(headActor(otherSchoolId), { email: 'head.other@module-test.example', fullName: 'Other Head', password: TEST_PASSWORD, roles: ['head_teacher'] });
  await ds.getRepository(User).update({ email: 'head.other@module-test.example' }, { mustChangePassword: false });
  T.other = (await login('head.other@module-test.example', TEST_PASSWORD)).body.token;
}, 180000);

afterAll(async () => {
  await app.close();
});

describe('library', () => {
  let bookId: string;
  let shelfBookId: string;
  let loanAId: string;
  let overdueLoanId: string;
  let staffId: string;

  it('a librarian adds a book with two copies', async () => {
    const res = await api()
      .post('/api/library/books')
      .set(as('librarian'))
      .send({ title: 'Introduction to Biology', author: 'A. Author', isbn: '9780000000001', copies: 2, shelf: 'B2' })
      .expect(201);
    bookId = res.body.id;
    expect(res.body.available).toBe(2);
  });

  it('refuses a book with no copies', async () => {
    await api().post('/api/library/books').set(as('librarian')).send({ title: 'No Copies Book', author: 'A. Author', copies: 0, shelf: 'B2' }).expect(400);
  });

  it('lists the book with the free copies', async () => {
    const res = await api().get('/api/library/books?q=Biology').set(as('librarian')).expect(200);
    expect(res.body[0]).toMatchObject({ id: bookId, available: 2 });
  });

  it('issues a copy to a learner, and refuses the same learner a second copy of the same book', async () => {
    const res = await api().post('/api/library/loans').set(as('librarian')).send({ bookId, learnerId: learners[0].id, dueOn: inDays(14) }).expect(201);
    loanAId = res.body.id;
    await api().post('/api/library/loans').set(as('librarian')).send({ bookId, learnerId: learners[0].id, dueOn: inDays(14) }).expect(409);
  });

  it('issues the second copy, then refuses a third because none is free', async () => {
    await api().post('/api/library/loans').set(as('librarian')).send({ bookId, learnerId: learners[1].id, dueOn: inDays(14) }).expect(201);
    const res = await api().post('/api/library/loans').set(as('librarian')).send({ bookId, learnerId: learners[2].id, dueOn: inDays(14) }).expect(409);
    expect(res.body.message).toMatch(/No copies/);
    const book = (await api().get('/api/library/books?q=Biology').set(as('librarian'))).body[0];
    expect(book.available).toBe(0);
  });

  it('returns a copy, and refuses a second return of the same loan', async () => {
    const res = await api().post(`/api/library/loans/${loanAId}/return`).set(as('librarian')).send({}).expect(201);
    expect(res.body.returnedOn).toBe(inDays(0));
    await api().post(`/api/library/loans/${loanAId}/return`).set(as('librarian')).send({}).expect(409);
  });

  it('refuses a due date before the issue date, and a loan with both a learner and a staff member', async () => {
    await api().post('/api/library/loans').set(as('librarian')).send({ bookId, learnerId: learners[3].id, issuedOn: inDays(0), dueOn: inDays(-3) }).expect(400);
    await api().post('/api/library/loans').set(as('librarian')).send({ bookId, learnerId: learners[3].id, userId: NIL_UUID, dueOn: inDays(14) }).expect(400);
  });

  it('a learner who has left cannot borrow', async () => {
    await ds.getRepository(Learner).update({ id: learners[3].id }, { status: 'left' });
    await api().post('/api/library/loans').set(as('librarian')).send({ bookId, learnerId: learners[3].id, dueOn: inDays(14) }).expect(409);
  });

  it('searches borrowers by name, returns no contact details, and lends to a staff member', async () => {
    const res = await api().get('/api/library/borrowers?q=Librarian').set(as('librarian')).expect(200);
    expect(res.body.staff[0].name).toBe('Librarian Check');
    staffId = res.body.staff[0].id;
    expect(JSON.stringify(res.body)).not.toContain('@');
    await api().post('/api/library/loans').set(as('librarian')).send({ bookId, userId: staffId, dueOn: inDays(14) }).expect(201);
  });

  it('lists an overdue loan with the days it is late', async () => {
    shelfBookId = (await api().post('/api/library/books').set(as('librarian')).send({ title: 'Shelf Atlas', author: 'C. Mapper', copies: 3, shelf: 'A1' })).body.id;
    const res = await api().post('/api/library/loans').set(as('librarian')).send({ bookId: shelfBookId, learnerId: learners[1].id, issuedOn: '2019-12-01', dueOn: '2019-12-15' }).expect(201);
    overdueLoanId = res.body.id;
    const list = await api().get('/api/library/loans?overdue=true').set(as('librarian')).expect(200);
    const row = list.body.find((l: any) => l.id === overdueLoanId);
    expect(row.overdue).toBe(true);
    expect(row.daysLate).toBeGreaterThan(0);
    expect(row.borrowerName).toBeTruthy();
  });

  it('texts the guardian of an overdue learner, and a second press the same day queues nothing new', async () => {
    const before = await countRows(`SELECT count(*)::int AS n FROM messages WHERE school_id = $1 AND reference LIKE 'library-overdue:%'`, [schoolId]);
    const first = await api().post('/api/library/overdue/message').set(as('librarian')).send({}).expect(201);
    expect(first.body.queued).toBeGreaterThanOrEqual(1);
    const afterFirst = await countRows(`SELECT count(*)::int AS n FROM messages WHERE school_id = $1 AND reference LIKE 'library-overdue:%'`, [schoolId]);
    expect(afterFirst - before).toBe(first.body.queued);
    await api().post('/api/library/overdue/message').set(as('librarian')).send({}).expect(201);
    const afterSecond = await countRows(`SELECT count(*)::int AS n FROM messages WHERE school_id = $1 AND reference LIKE 'library-overdue:%'`, [schoolId]);
    expect(afterSecond).toBe(afterFirst);
  });

  it('a role without the message action cannot send reminders', async () => {
    await api().post('/api/library/overdue/message').set(as('nurse')).send({}).expect(403);
  });

  it('prints the overdue list as a PDF and exports the catalogue as CSV', async () => {
    await api().get('/api/library/overdue.pdf').set(as('librarian')).expect(200).expect('Content-Type', /application\/pdf/);
    const csv = await api().get('/api/library/books/export.csv').set(as('librarian')).expect(200).expect('Content-Type', /text\/csv/);
    expect(csv.text).toContain('Introduction to Biology');
  });

  it('shares a book note to the head teacher inbox', async () => {
    await api().post(`/api/library/books/${bookId}/share`).set(as('librarian')).send({ toRoles: ['head_teacher'], title: 'Biology copies free' }).expect(201);
    const inbox = await api().get('/api/messages/inbox').set(as('head_teacher')).expect(200);
    expect(inbox.body.some((s: any) => s.title === 'Biology copies free')).toBe(true);
  });

  it('writes audit rows for each issue and return', async () => {
    expect(await countRows(`SELECT count(*)::int AS n FROM audit_logs WHERE school_id = $1 AND table_name = 'library_loans' AND action = 'create'`, [schoolId])).toBeGreaterThanOrEqual(4);
    expect(await countRows(`SELECT count(*)::int AS n FROM audit_logs WHERE school_id = $1 AND table_name = 'library_loans' AND action = 'return'`, [schoolId])).toBeGreaterThanOrEqual(1);
  });

  it('a nurse gets 403 on every library route', async () => {
    await api().get('/api/library/books').set(as('nurse')).expect(403);
    await api().post('/api/library/books').set(as('nurse')).send({ title: 'Nope', author: 'Nope', copies: 1, shelf: 'X' }).expect(403);
    await api().get('/api/library/loans').set(as('nurse')).expect(403);
    await api().post('/api/library/loans').set(as('nurse')).send({ bookId, learnerId: learners[0].id, dueOn: inDays(14) }).expect(403);
    await api().get('/api/library/overdue.pdf').set(as('nurse')).expect(403);
  });

  it('a null field in an update is treated as not sent', async () => {
    const res = await api().patch(`/api/library/books/${bookId}`).set(as('librarian')).send({ shelf: null, copies: null, isbn: null }).expect(200);
    expect(res.body).toMatchObject({ shelf: 'B2', copies: 2 });
  });

  it('another school sees no books or loans and cannot change or lend ours', async () => {
    const h = { authorization: `Bearer ${T.other}` };
    expect((await api().get('/api/library/books').set(h).expect(200)).body).toEqual([]);
    expect((await api().get('/api/library/loans').set(h).expect(200)).body).toEqual([]);
    await api().patch(`/api/library/books/${bookId}`).set(h).send({ shelf: 'Z9' }).expect(404);
    await api().post(`/api/library/loans/${overdueLoanId}/return`).set(h).send({}).expect(404);
    await api().post('/api/library/loans').set(h).send({ bookId, learnerId: learners[0].id, dueOn: inDays(14) }).expect(404);
  });
});

describe('lab', () => {
  let tubesId: string;
  let acidId: string;
  let practicalId: string;

  it('a lab technician enters an item with ten in stock', async () => {
    const res = await api()
      .post('/api/lab/items')
      .set(as('lab'))
      .send({ name: 'Test tubes', category: 'apparatus', unit: 'pcs', minimumLevel: 5, openingQuantity: 10, location: 'Cupboard 2' })
      .expect(201);
    tubesId = res.body.id;
    expect(res.body.quantity).toBe(10);
  });

  it('refuses a duplicate item name', async () => {
    await api().post('/api/lab/items').set(as('lab')).send({ name: 'Test tubes', category: 'apparatus', unit: 'pcs' }).expect(409);
  });

  it('receives stock, and a count sets the stock to the counted figure', async () => {
    const r = await api().post(`/api/lab/items/${tubesId}/receive`).set(as('lab')).send({ quantity: 5, note: 'Delivery' }).expect(201);
    expect(r.body.quantity).toBe(15);
    await api().post(`/api/lab/items/${tubesId}/receive`).set(as('lab')).send({ quantity: 0 }).expect(400);
    const c = await api().post(`/api/lab/items/${tubesId}/count`).set(as('lab')).send({ countedQuantity: 12, note: 'Two broke in class' }).expect(201);
    expect(c.body.quantity).toBe(12);
    await api().post(`/api/lab/items/${tubesId}/count`).set(as('lab')).send({ countedQuantity: 12, note: 'Same figure again' }).expect(400);
  });

  it('plans a practical for a class, and refuses an unknown class', async () => {
    const res = await api()
      .post('/api/lab/practicals')
      .set(as('lab'))
      .send({ classId, subject: 'Biology', title: 'Osmosis practical', practicalOn: inDays(3) })
      .expect(201);
    practicalId = res.body.id;
    expect(res.body.status).toBe('planned');
    await api().post('/api/lab/practicals').set(as('lab')).send({ classId: NIL_UUID, subject: 'Biology', title: 'Ghost class', practicalOn: inDays(3) }).expect(404);
  });

  it('issues stock to the practical, and refuses more than is on the shelf', async () => {
    const r = await api().post(`/api/lab/items/${tubesId}/issue`).set(as('lab')).send({ practicalId, quantity: 4 }).expect(201);
    expect(r.body.quantity).toBe(8);
    await api().post(`/api/lab/items/${tubesId}/issue`).set(as('lab')).send({ practicalId, quantity: 20 }).expect(409);
  });

  it('returns apparatus, and refuses to return more than is still out', async () => {
    const r = await api().post(`/api/lab/items/${tubesId}/return`).set(as('lab')).send({ practicalId, quantity: 3 }).expect(201);
    expect(r.body.quantity).toBe(11);
    await api().post(`/api/lab/items/${tubesId}/return`).set(as('lab')).send({ practicalId, quantity: 5 }).expect(409);
    const detail = await api().get(`/api/lab/practicals/${practicalId}`).set(as('lab')).expect(200);
    expect(detail.body.lines[0]).toMatchObject({ name: 'Test tubes', issued: 4, returned: 3, outstanding: 1 });
  });

  it('marks the practical done: then no more items can be issued to it, and its title is fixed', async () => {
    await api().patch(`/api/lab/practicals/${practicalId}`).set(as('lab')).send({ status: 'done', notes: 'Class finished on time' }).expect(200);
    await api().post(`/api/lab/items/${tubesId}/issue`).set(as('lab')).send({ practicalId, quantity: 1 }).expect(409);
    await api().patch(`/api/lab/practicals/${practicalId}`).set(as('lab')).send({ title: 'Renamed after the event' }).expect(409);
  });

  it('flags low stock, and lists the movement log with the balance after each line', async () => {
    acidId = (await api().post('/api/lab/items').set(as('lab')).send({ name: 'Dilute acid', category: 'chemical', unit: 'L', minimumLevel: 2, openingQuantity: 1, hazard: 'Corrosive: gloves and goggles' })).body.id;
    const low = await api().get('/api/lab/items?low=true').set(as('lab')).expect(200);
    expect(low.body.map((i: any) => i.id)).toContain(acidId);
    expect(low.body.map((i: any) => i.id)).not.toContain(tubesId);
    const moves = await api().get(`/api/lab/movements?itemId=${tubesId}`).set(as('lab')).expect(200);
    const kinds = moves.body.map((m: any) => m.kind);
    expect(kinds).toEqual(expect.arrayContaining(['receive', 'count', 'issue', 'return']));
    expect(moves.body[0].balanceAfter).toBe(11);
  });

  it('shares the practical with the head teacher inbox', async () => {
    await api().post(`/api/lab/practicals/${practicalId}/share`).set(as('lab')).send({ toRoles: ['head_teacher'], title: 'Osmosis practical summary' }).expect(201);
    const inbox = await api().get('/api/messages/inbox').set(as('head_teacher')).expect(200);
    expect(inbox.body.some((s: any) => s.title === 'Osmosis practical summary')).toBe(true);
  });

  it('prints the stock as a PDF, exports it as CSV, and writes audit rows', async () => {
    await api().get('/api/lab/stock.pdf').set(as('lab')).expect(200).expect('Content-Type', /application\/pdf/);
    const csv = await api().get('/api/lab/items/export.csv').set(as('lab')).expect(200).expect('Content-Type', /text\/csv/);
    expect(csv.text).toContain('Test tubes');
    expect(await countRows(`SELECT count(*)::int AS n FROM audit_logs WHERE school_id = $1 AND table_name = 'lab_movements'`, [schoolId])).toBeGreaterThanOrEqual(5);
  });

  it('a null field in an item update is treated as not sent', async () => {
    const res = await api().patch(`/api/lab/items/${tubesId}`).set(as('lab')).send({ minimumLevel: null, location: null }).expect(200);
    expect(res.body).toMatchObject({ minimumLevel: 5, location: 'Cupboard 2' });
  });

  it('a nurse gets 403, and another school cannot see or move our stock', async () => {
    await api().get('/api/lab/items').set(as('nurse')).expect(403);
    await api().post('/api/lab/items').set(as('nurse')).send({ name: 'Nope', category: 'apparatus', unit: 'pcs' }).expect(403);
    const h = { authorization: `Bearer ${T.other}` };
    expect((await api().get('/api/lab/items').set(h).expect(200)).body).toEqual([]);
    await api().patch(`/api/lab/items/${tubesId}`).set(h).send({ location: 'Elsewhere' }).expect(404);
    await api().post(`/api/lab/items/${tubesId}/issue`).set(h).send({ practicalId, quantity: 1 }).expect(404);
    await api().get(`/api/lab/practicals/${practicalId}`).set(h).expect(404);
  });
});

describe('store', () => {
  let paperId: string;
  let chalkId: string;
  let reqApprovedId: string;
  let reqHeadId: string;
  let reqRejectId: string;
  let reqBigId: string;

  it('a storekeeper enters an item and receives stock, and the unit cost is a weighted average', async () => {
    paperId = (await api().post('/api/store/items').set(as('storekeeper')).send({ name: 'A4 paper', category: 'Stationery', unit: 'ream', reorderLevel: 5 }).expect(201)).body.id;
    const r1 = await api().post(`/api/store/items/${paperId}/receive`).set(as('storekeeper')).send({ quantity: 20, unitCost: 18000, supplier: 'Kampala Stationers', deliveryNote: 'DN-1' }).expect(201);
    expect(r1.body).toMatchObject({ quantity: 20, unitCost: 18000 });
    const r2 = await api().post(`/api/store/items/${paperId}/receive`).set(as('storekeeper')).send({ quantity: 10, unitCost: 21000, supplier: 'Kampala Stationers' }).expect(201);
    // (20 x 18,000 + 10 x 21,000) / 30 = 19,000
    expect(r2.body).toMatchObject({ quantity: 30, unitCost: 19000 });
    await api().post(`/api/store/items/${paperId}/receive`).set(as('storekeeper')).send({ quantity: 1, unitCost: 1 }).expect(400);
  });

  it('a storekeeper raises a requisition, and the number follows the REQ/year pattern', async () => {
    const res = await api()
      .post('/api/store/requisitions')
      .set(as('storekeeper'))
      .send({ department: 'Mathematics', note: 'Term one tests', lines: [{ itemId: paperId, quantity: 4 }] })
      .expect(201);
    reqApprovedId = res.body.id;
    expect(res.body.requisitionNo).toMatch(/^REQ\/\d{4}\/\d{4}$/);
    expect(res.body.status).toBe('pending');
    await api()
      .post('/api/store/requisitions')
      .set(as('storekeeper'))
      .send({ department: 'Mathematics', lines: [{ itemId: paperId, quantity: 1 }, { itemId: paperId, quantity: 2 }] })
      .expect(400);
  });

  it('a storekeeper cannot approve, and the approval is refused to a role without it', async () => {
    await api().post(`/api/store/requisitions/${reqApprovedId}/approve`).set(as('storekeeper')).send({}).expect(403);
    await api().post(`/api/store/items/${paperId}/adjust`).set(as('storekeeper')).send({ newQuantity: 1, reason: 'Trying to change stock' }).expect(403);
  });

  it('the head teacher approves: stock goes down, and a second approval is refused', async () => {
    const res = await api().post(`/api/store/requisitions/${reqApprovedId}/approve`).set(as('head_teacher')).send({ note: 'Approved' }).expect(201);
    expect(res.body.status).toBe('approved');
    expect(res.body.decidedByName).toBeTruthy();
    const item = (await api().get('/api/store/items').set(as('storekeeper'))).body.find((i: any) => i.id === paperId);
    expect(item.quantity).toBe(26);
    await api().post(`/api/store/requisitions/${reqApprovedId}/approve`).set(as('head_teacher')).send({}).expect(409);
  });

  it('nobody approves a requisition they raised', async () => {
    reqHeadId = (await api().post('/api/store/requisitions').set(as('head_teacher')).send({ department: 'Admin', lines: [{ itemId: paperId, quantity: 1 }] })).body.id;
    await api().post(`/api/store/requisitions/${reqHeadId}/approve`).set(as('head_teacher')).send({}).expect(403);
  });

  it('an approval that would take more than the stock held is refused and stays pending', async () => {
    reqBigId = (await api().post('/api/store/requisitions').set(as('storekeeper')).send({ department: 'Science', lines: [{ itemId: paperId, quantity: 500 }] })).body.id;
    const res = await api().post(`/api/store/requisitions/${reqBigId}/approve`).set(as('head_teacher')).send({}).expect(409);
    expect(res.body.message).toMatch(/Not enough in stock/);
    const pending = await api().get('/api/store/requisitions?status=pending').set(as('storekeeper')).expect(200);
    expect(pending.body.map((r: any) => r.id)).toContain(reqBigId);
  });

  it('the head teacher rejects a request with a reason, and it cannot be approved afterwards', async () => {
    reqRejectId = (await api().post('/api/store/requisitions').set(as('storekeeper')).send({ department: 'Music', lines: [{ itemId: paperId, quantity: 1 }] })).body.id;
    await api().post(`/api/store/requisitions/${reqRejectId}/reject`).set(as('storekeeper')).send({ reason: 'Not needed' }).expect(403);
    const res = await api().post(`/api/store/requisitions/${reqRejectId}/reject`).set(as('head_teacher')).send({ reason: 'Not needed this term' }).expect(201);
    expect(res.body.status).toBe('rejected');
    await api().post(`/api/store/requisitions/${reqRejectId}/approve`).set(as('head_teacher')).send({}).expect(409);
  });

  it('a stock count correction needs approval, and a count that matches is refused', async () => {
    const r = await api().post(`/api/store/items/${paperId}/adjust`).set(as('head_teacher')).send({ newQuantity: 25, reason: 'Recount after term one' }).expect(201);
    expect(r.body.quantity).toBe(25);
    await api().post(`/api/store/items/${paperId}/adjust`).set(as('head_teacher')).send({ newQuantity: 25, reason: 'Same figure' }).expect(400);
  });

  it('the movement log shows the issue with its requisition number and the adjustment with its reason', async () => {
    const moves = await api().get(`/api/store/movements?itemId=${paperId}`).set(as('storekeeper')).expect(200);
    const issue = moves.body.find((m: any) => m.kind === 'issue');
    expect(issue.reference).toMatch(/^REQ\//);
    expect(issue.quantity).toBe(-4);
    const adj = moves.body.find((m: any) => m.kind === 'adjust');
    expect(adj.note).toBe('Recount after term one');
  });

  it('flags items at or below their reorder level', async () => {
    chalkId = (await api().post('/api/store/items').set(as('storekeeper')).send({ name: 'Chalk box', unit: 'box', reorderLevel: 10 })).body.id;
    const low = await api().get('/api/store/items?low=true').set(as('storekeeper')).expect(200);
    expect(low.body.map((i: any) => i.id)).toContain(chalkId);
    expect(low.body.map((i: any) => i.id)).not.toContain(paperId);
  });

  it('shares an approved requisition with the head teacher inbox, and prints the slip and the stock', async () => {
    await api().post(`/api/store/requisitions/${reqApprovedId}/share`).set(as('storekeeper')).send({ toRoles: ['head_teacher'], title: 'Maths paper issued' }).expect(201);
    const inbox = await api().get('/api/messages/inbox').set(as('head_teacher')).expect(200);
    expect(inbox.body.some((s: any) => s.title === 'Maths paper issued')).toBe(true);
    await api().get(`/api/store/requisitions/${reqApprovedId}/slip.pdf`).set(as('storekeeper')).expect(200).expect('Content-Type', /application\/pdf/);
    await api().get('/api/store/stock.pdf').set(as('storekeeper')).expect(200).expect('Content-Type', /application\/pdf/);
    const csv = await api().get('/api/store/items/export.csv').set(as('storekeeper')).expect(200).expect('Content-Type', /text\/csv/);
    expect(csv.text).toContain('A4 paper');
  });

  it('writes an approval audit row, and a nurse gets 403', async () => {
    expect(await countRows(`SELECT count(*)::int AS n FROM audit_logs WHERE school_id = $1 AND table_name = 'store_requisitions' AND action = 'approve'`, [schoolId])).toBeGreaterThanOrEqual(1);
    await api().get('/api/store/items').set(as('nurse')).expect(403);
  });

  it('a null field in a stock item update is treated as not sent', async () => {
    const res = await api().patch(`/api/store/items/${paperId}`).set(as('storekeeper')).send({ reorderLevel: null, category: null }).expect(200);
    expect(res.body).toMatchObject({ reorderLevel: 5, category: 'Stationery' });
  });

  it('another school sees no stock or requisitions and cannot approve or receive ours', async () => {
    const h = { authorization: `Bearer ${T.other}` };
    expect((await api().get('/api/store/items').set(h).expect(200)).body).toEqual([]);
    expect((await api().get('/api/store/requisitions?status=all').set(h).expect(200)).body).toEqual([]);
    await api().post(`/api/store/requisitions/${reqBigId}/approve`).set(h).send({}).expect(404);
    await api().post(`/api/store/items/${paperId}/receive`).set(h).send({ quantity: 1, unitCost: 1, supplier: 'Nobody' }).expect(404);
  });
});

describe('sports', () => {
  let teamId: string;
  let emptyTeamId: string;
  let fixtureId: string;

  it('a sports master creates a team, and a duplicate name is refused', async () => {
    const res = await api().post('/api/sports/teams').set(as('sports')).send({ name: 'Football senior boys', sport: 'Football', coach: 'Test Coach' }).expect(201);
    teamId = res.body.id;
    await api().post('/api/sports/teams').set(as('sports')).send({ name: 'Football senior boys', sport: 'Football' }).expect(409);
  });

  it('adds an active learner once, and refuses a learner who has left or an unknown learner', async () => {
    const m = await api().post(`/api/sports/teams/${teamId}/members`).set(as('sports')).send({ learnerId: learners[0].id, position: 'Goalkeeper' }).expect(201);
    expect(m.body.id).toBeTruthy();
    await api().post(`/api/sports/teams/${teamId}/members`).set(as('sports')).send({ learnerId: learners[0].id }).expect(409);
    await api().post(`/api/sports/teams/${teamId}/members`).set(as('sports')).send({ learnerId: learners[3].id }).expect(409);
    await api().post(`/api/sports/teams/${teamId}/members`).set(as('sports')).send({ learnerId: NIL_UUID }).expect(404);
  });

  it('lists the squad with names and admission numbers', async () => {
    const res = await api().get(`/api/sports/teams/${teamId}/members`).set(as('sports')).expect(200);
    expect(res.body).toHaveLength(1);
    expect(res.body[0]).toMatchObject({ learnerId: learners[0].id, position: 'Goalkeeper', admissionNo: learners[0].admissionNo });
  });

  it('plans a fixture; a fixture cannot be marked played without both scores', async () => {
    const res = await api().post(`/api/sports/teams/${teamId}/fixtures`).set(as('sports')).send({ opponent: 'Kampala High', venue: 'Home ground', fixtureOn: inDays(10) }).expect(201);
    fixtureId = res.body.id;
    expect(res.body.status).toBe('planned');
    await api().patch(`/api/sports/fixtures/${fixtureId}`).set(as('sports')).send({ status: 'played', ourScore: 3 }).expect(400);
  });

  it('records a result, and cancels another fixture (clearing its scores)', async () => {
    const played = await api().patch(`/api/sports/fixtures/${fixtureId}`).set(as('sports')).send({ status: 'played', ourScore: 3, theirScore: 1 }).expect(200);
    expect(played.body).toMatchObject({ status: 'played', ourScore: 3, theirScore: 1 });
    const second = await api().post(`/api/sports/teams/${teamId}/fixtures`).set(as('sports')).send({ opponent: 'Namasagali', fixtureOn: inDays(20) }).expect(201);
    const cancelled = await api().patch(`/api/sports/fixtures/${second.body.id}`).set(as('sports')).send({ status: 'cancelled' }).expect(200);
    expect(cancelled.body).toMatchObject({ status: 'cancelled', ourScore: null, theirScore: null });
    const list = await api().get(`/api/sports/fixtures?teamId=${teamId}`).set(as('sports')).expect(200);
    expect(list.body.every((f: any) => f.teamName === 'Football senior boys')).toBe(true);
  });

  it('texts the guardian of each active member once', async () => {
    const phone = '+256700000001';
    const before = await countRows(`SELECT count(*)::int AS n FROM messages WHERE to_phone = $1`, [phone]);
    const res = await api().post(`/api/sports/teams/${teamId}/message`).set(as('sports')).send({ body: 'Kit check on Friday at 8am.' }).expect(201);
    expect(res.body.queued).toBeGreaterThanOrEqual(1);
    // The guardian's number gets one text, however many of their children are in the squad.
    expect(await countRows(`SELECT count(*)::int AS n FROM messages WHERE to_phone = $1`, [phone])).toBe(before + 1);
  });

  it('a team with no active members cannot send a text', async () => {
    emptyTeamId = (await api().post('/api/sports/teams').set(as('sports')).send({ name: 'Netball', sport: 'Netball' })).body.id;
    await api().post(`/api/sports/teams/${emptyTeamId}/message`).set(as('sports')).send({ body: 'Hello' }).expect(400);
  });

  it('prints the roster and exports fixtures as CSV', async () => {
    await api().get(`/api/sports/teams/${teamId}/roster.pdf`).set(as('sports')).expect(200).expect('Content-Type', /application\/pdf/);
    const csv = await api().get('/api/sports/fixtures/export.csv').set(as('sports')).expect(200).expect('Content-Type', /text\/csv/);
    expect(csv.text).toContain('Football senior boys');
  });

  it('shares the team summary with the head teacher inbox', async () => {
    await api().post(`/api/sports/teams/${teamId}/share`).set(as('sports')).send({ toRoles: ['head_teacher'], title: 'Football squad list' }).expect(201);
    const inbox = await api().get('/api/messages/inbox').set(as('head_teacher')).expect(200);
    expect(inbox.body.some((s: any) => s.title === 'Football squad list')).toBe(true);
  });

  it('removes a member once, and writes audit rows for the squad changes', async () => {
    await api().delete(`/api/sports/teams/${teamId}/members/${learners[0].id}`).set(as('sports')).expect(200);
    await api().delete(`/api/sports/teams/${teamId}/members/${learners[0].id}`).set(as('sports')).expect(404);
    expect(await countRows(`SELECT count(*)::int AS n FROM audit_logs WHERE school_id = $1 AND table_name = 'sports_members' AND action = 'delete'`, [schoolId])).toBeGreaterThanOrEqual(1);
    expect(await countRows(`SELECT count(*)::int AS n FROM audit_logs WHERE school_id = $1 AND table_name = 'sports_teams' AND action = 'send'`, [schoolId])).toBeGreaterThanOrEqual(1);
  });

  it('a nurse gets 403 on sports routes', async () => {
    await api().get('/api/sports/teams').set(as('nurse')).expect(403);
    await api().post(`/api/sports/teams/${teamId}/message`).set(as('nurse')).send({ body: 'Hello' }).expect(403);
  });

  it('a null field in a team update is treated as not sent', async () => {
    const res = await api().patch(`/api/sports/teams/${teamId}`).set(as('sports')).send({ coach: null }).expect(200);
    expect(res.body.coach).toBe('Test Coach');
  });

  it('another school sees no teams and cannot touch ours', async () => {
    const h = { authorization: `Bearer ${T.other}` };
    expect((await api().get('/api/sports/teams').set(h).expect(200)).body).toEqual([]);
    await api().get(`/api/sports/teams/${teamId}/members`).set(h).expect(404);
    await api().post(`/api/sports/teams/${teamId}/message`).set(h).send({ body: 'Hello' }).expect(404);
    await api().patch(`/api/sports/fixtures/${fixtureId}`).set(h).send({ venue: 'Elsewhere' }).expect(404);
    await api().post(`/api/sports/teams/${teamId}/members`).set(h).send({ learnerId: learners[1].id }).expect(404);
  });
});
