import 'reflect-metadata';
import { INestApplicationContext } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { DataSource } from 'typeorm';
import { AppModule } from '../app.module';
import { Actor } from '../common/decorators';
import { permissionsForRoles, resolveTable, RoleCode } from '../common/permissions';
import { School } from '../modules/school/school.entities';
import { SchoolService } from '../modules/school/school.service';
import { UsersService } from '../modules/users/users.service';
import { User } from '../modules/users/user.entities';
import { LearnersService } from '../modules/learners/learners.service';
import { AdmissionsService } from '../modules/admissions/admissions.service';
import { AttendanceService } from '../modules/attendance/attendance.service';
import { AssessmentsService } from '../modules/assessments/assessments.service';
import { ResultsService } from '../modules/results/results.service';
import { FeesService } from '../modules/fees/fees.service';
import { FinanceService } from '../modules/finance/finance.service';

// Demo data only. Every account uses this password. Never run the seed against a real school.
export const DEMO_PASSWORD = 'password123';
export const DEMO_SCHOOL = 'Sample School';
// Demo sign-up code. A real school sets its own code and shares it only with people it invites.
export const SIGNUP_CODE = 'SAMPLE-2026';

const ACCOUNTS: { email: string; name: string; role: RoleCode }[] = [
  { email: 'head@sample.test', name: 'Head Teacher (demo)', role: 'head_teacher' },
  { email: 'dos@sample.test', name: 'Director of Studies (demo)', role: 'dos' },
  { email: 'hod.sciences@sample.test', name: 'HOD Sciences (demo)', role: 'hod' },
  { email: 'class.s3@sample.test', name: 'Class Teacher S.3A (demo)', role: 'class_teacher' },
  { email: 'teacher@sample.test', name: 'Subject Teacher (demo)', role: 'teacher' },
  { email: 'bursar@sample.test', name: 'Bursar (demo)', role: 'bursar' },
  { email: 'registrar@sample.test', name: 'Registrar (demo)', role: 'registrar' },
  { email: 'nurse@sample.test', name: 'Nurse (demo)', role: 'nurse' },
  { email: 'itadmin@sample.test', name: 'IT Admin (demo)', role: 'it_admin' },
];

const GIVEN = ['Brian', 'Grace', 'David', 'Faith', 'Peter', 'Sarah', 'Isaac', 'Judith', 'Ronald', 'Esther', 'Moses', 'Prossy', 'Dennis', 'Agnes', 'Simon', 'Ruth', 'Derrick', 'Annet', 'Collins', 'Mercy'];
const FAMILY = ['Asiimwe', 'Nakato', 'Okello', 'Akello', 'Byaruhanga', 'Namukasa', 'Mugisha', 'Atim', 'Kato', 'Nansubuga', 'Ssempala', 'Tumusiime', 'Nabirye', 'Lubega', 'Apio', 'Kiiza', 'Mutesi', 'Wasswa', 'Achan', 'Nalwoga'];

// The seed acts through the real services, with each role's default permissions.
function actorFor(schoolId: string, roles: RoleCode[], userId: string | null, name: string): Actor {
  const perms = permissionsForRoles(resolveTable([]), roles);
  return { userId: userId as string, schoolId, name, roles, permissions: [...perms], ip: null };
}

export async function seed(app: INestApplicationContext): Promise<{ skipped: boolean; schoolId?: string; accounts?: typeof ACCOUNTS }> {
  const ds = app.get(DataSource);
  const schoolRepo = ds.getRepository(School);
  const existing = await schoolRepo.findOne({ where: { name: DEMO_SCHOOL } });
  if (existing) {
    // Databases seeded before sign-up existed get the demo code added.
    if (!existing.settings?.signupCode) {
      existing.settings = { ...existing.settings, signupCode: SIGNUP_CODE };
      await schoolRepo.save(existing);
    }
    return { skipped: true };
  }

  const school = await schoolRepo.save(
    schoolRepo.create({
      name: DEMO_SCHOOL,
      emisNumber: null,
      settings: { address: 'Plot 12, Demo Road, Kampala', phone: '+256 700 000 000', headTeacherName: 'Head Teacher (demo)', receiptPrefix: 'RCT', signupCode: SIGNUP_CODE },
    }),
  );
  const sid = school.id;
  const seedActor = actorFor(sid, ['head_teacher'], null, 'Seed');
  const schools = app.get(SchoolService);
  const users = app.get(UsersService);
  const learners = app.get(LearnersService);
  const admissions = app.get(AdmissionsService);
  const attendance = app.get(AttendanceService);
  const assessments = app.get(AssessmentsService);
  const results = app.get(ResultsService);
  const fees = app.get(FeesService);
  const finance = app.get(FinanceService);

  // Accounts. The class teacher's id is needed when S.3A is created, so every account is made first.
  const ids = new Map<string, string>();
  for (const a of ACCOUNTS) {
    const u = await users.create(seedActor, { email: a.email, fullName: a.name, password: DEMO_PASSWORD, roles: [a.role] });
    ids.set(a.role, u.id);
  }
  // Demo accounts sign in straight away. Real staff accounts get a temporary password and must choose their own.
  await app.get(DataSource).getRepository(User).update({ schoolId: sid }, { mustChangePassword: false });
  const who = (role: RoleCode) => actorFor(sid, [role], ids.get(role)!, ACCOUNTS.find((a) => a.role === role)!.name);
  const head = who('head_teacher');
  const dos = who('dos');
  const hod = who('hod');
  const classTeacher = who('class_teacher');
  const teacher = who('teacher');
  const bursar = who('bursar');
  const registrar = who('registrar');

  // Academic calendar.
  const y26 = await schools.createYear(seedActor, { name: '2026', startsOn: '2026-02-02', endsOn: '2026-12-18' });
  const y27 = await schools.createYear(seedActor, { name: '2027', startsOn: '2027-02-01', endsOn: '2027-12-03' });
  await schools.createTerm(seedActor, { yearId: y26.id, name: 'Term 1', ordinal: 1, startsOn: '2026-02-02', endsOn: '2026-04-30' });
  await schools.createTerm(seedActor, { yearId: y26.id, name: 'Term 2', ordinal: 2, startsOn: '2026-05-04', endsOn: '2026-08-14' });
  const t3 = await schools.createTerm(seedActor, { yearId: y26.id, name: 'Term 3', ordinal: 3, startsOn: '2026-08-24', endsOn: '2026-12-18' });
  await schools.createTerm(seedActor, { yearId: y27.id, name: 'Term 1', ordinal: 1, startsOn: '2027-02-01', endsOn: '2027-04-30' });
  await schools.setCurrentTerm(seedActor, t3.id);

  // Classes. S.3A has a class teacher and the full demo roll.
  await schools.createClass(seedActor, { level: 'Nursery', stream: 'A', name: 'Nursery A' });
  await schools.createClass(seedActor, { level: 'P7', stream: 'A', name: 'P.7A' });
  const s1 = await schools.createClass(seedActor, { level: 'S1', stream: 'A', name: 'S.1A' });
  const s3 = await schools.createClass(seedActor, { level: 'S3', stream: 'A', name: 'S.3A', classTeacherId: ids.get('class_teacher')! });
  for (const level of ['S2', 'S4', 'S5', 'S6']) {
    await schools.createClass(seedActor, { level, stream: 'A', name: `S.${level.slice(1)}A` });
  }

  const mth = await schools.createArea(seedActor, { code: 'MTH', name: 'Mathematics', department: 'Sciences' });
  const eng = await schools.createArea(seedActor, { code: 'ENG', name: 'English Language', department: 'Languages' });
  const bio = await schools.createArea(seedActor, { code: 'BIO', name: 'Biology', department: 'Sciences' });
  await schools.createArea(seedActor, { code: 'HIS', name: 'History', department: 'Humanities' });

  // Learners. Each gets a guardian and a recorded consent through the normal enrolment path.
  const enrolled: { id: string; boarding: boolean }[] = [];
  const enrolClass = async (classId: string, count: number, offset: number) => {
    for (let i = 0; i < count; i++) {
      const n = i + offset;
      const boarding = n % 3 === 0;
      const l = await learners.enrol(registrar, {
        firstName: GIVEN[n % 20],
        lastName: FAMILY[(n * 7) % 20],
        gender: n % 2 ? 'female' : 'male',
        dateOfBirth: `${2011 + (n % 2)}-${String((n % 12) + 1).padStart(2, '0')}-15`,
        classId,
        boarding,
        enrolledOn: '2026-02-02',
        consentGiven: true,
        guardians: [
          {
            name: `${FAMILY[(n * 3) % 20]} ${GIVEN[(n * 5) % 20]}`,
            relationship: n % 2 ? 'Mother' : 'Father',
            phone: `0772${String(100000 + n).slice(-6)}`,
            isPrimary: true,
            receivesSms: true,
          },
        ],
      });
      if (classId === s3.id) enrolled.push({ id: l.id, boarding });
    }
  };
  await enrolClass(s3.id, 40, 0);
  await enrolClass(s1.id, 6, 40);

  // Fees for Term 3, then invoices for S.3A, then some payments.
  const dayItems = [
    { name: 'Tuition', amount: 850000 },
    { name: 'Development', amount: 100000 },
    { name: 'Activities', amount: 50000 },
  ];
  await fees.upsertStructure(bursar, { termId: t3.id, level: 'S3', boarding: false, items: dayItems });
  await fees.upsertStructure(bursar, { termId: t3.id, level: 'S3', boarding: true, items: [...dayItems, { name: 'Boarding', amount: 650000 }] });
  await fees.generateInvoices(bursar, { termId: t3.id, classId: s3.id });
  const invoices = await fees.listInvoices(bursar, { termId: t3.id, classId: s3.id });
  const methods = ['cash', 'bank_slip', 'mtn_momo'];
  for (let i = 0; i < Math.min(12, invoices.length); i++) {
    const inv = invoices[i];
    const method = methods[i % methods.length];
    await fees.recordPayment(bursar, {
      invoiceId: inv.id,
      amount: inv.amountDue / 2,
      method,
      reference: method === 'cash' ? undefined : `${method.toUpperCase()}-${i + 1}`,
    });
  }

  // Assessments for S.3A: subject tests and exams. Marks are entered by a teacher, moderated by the HOD, locked by the DOS.
  const plan: { learningAreaId: string; title: string; maxScore: number; weight: number }[] = [
    { learningAreaId: mth.id, title: 'Mid-term test', maxScore: 50, weight: 30 },
    { learningAreaId: mth.id, title: 'End-term exam', maxScore: 100, weight: 70 },
    { learningAreaId: eng.id, title: 'Mid-term test', maxScore: 50, weight: 30 },
    { learningAreaId: eng.id, title: 'End-term exam', maxScore: 100, weight: 70 },
    { learningAreaId: bio.id, title: 'End-term exam', maxScore: 100, weight: 100 },
  ];
  for (let idx = 0; idx < plan.length; idx++) {
    const p = plan[idx];
    const a = await assessments.create(teacher, { classId: s3.id, learningAreaId: p.learningAreaId, termId: t3.id, title: p.title, maxScore: p.maxScore, weight: p.weight });
    const entries = enrolled.map((l, k) => ({
      learnerId: l.id,
      score: idx === 4 && k === 0 ? null : (k * 13 + idx * 7) % (p.maxScore + 1),
      absent: idx === 4 && k === 0,
    }));
    await assessments.enterMarks(teacher, a.id, entries);
    await assessments.moderate(hod, a.id);
    await assessments.lock(dos, a.id);
  }

  // One open assessment in S.1A, partly marked, to show marks still in progress.
  const open = await assessments.create(teacher, { classId: s1.id, learningAreaId: mth.id, termId: t3.id, title: 'Mid-term test', maxScore: 50, weight: 100 });
  const s1Pupils = await learners.list(registrar, { classId: s1.id, pageSize: 200 });
  await assessments.enterMarks(teacher, open.id, s1Pupils.items.slice(0, 3).map((p, k) => ({ learnerId: p.id, score: 20 + k })));

  // Report cards for S.3A. Class teacher remarks first, then the head approves the first five.
  await results.generate(dos, s3.id, t3.id);
  const cards = await results.list(dos, { classId: s3.id, termId: t3.id });
  for (const c of cards.slice(0, 5)) {
    await results.remark(classTeacher, c.id, { classTeacherRemark: 'Good progress this term. Keep working on consistency.' });
    await results.approve(head, c.id, { headRemark: 'Well done.' });
  }

  // Attendance for the last school days. One learner is absent two days running, which triggers a parent alert.
  const days = ['2026-12-14', '2026-12-15', '2026-12-16', '2026-12-17', '2026-12-18'];
  for (const date of days) {
    await attendance.saveRegister(classTeacher, {
      classId: s3.id,
      date,
      entries: enrolled.map((l, k) => ({
        learnerId: l.id,
        status: (date >= '2026-12-16' && date <= '2026-12-17' && k === 4) || (date === '2026-12-18' && k === 9)
          ? 'absent'
          : date === '2026-12-15' && k === 2
            ? 'late'
            : 'present',
      })),
    });
  }

  // Admissions: one application ready for approval, one still missing documents.
  const ready = await admissions.create(registrar, {
    firstName: 'Mercy',
    lastName: 'Atim',
    gender: 'female',
    requestedClassId: s1.id,
    previousSchool: 'Sample Primary School (demo)',
    guardianName: 'Atim Okello',
    guardianRelationship: 'Mother',
    guardianPhone: '0773000111',
    consentGiven: true,
  });
  await admissions.setDocuments(registrar, ready.id, { birthCertificate: true, previousReport: true, passportPhoto: true });
  await admissions.create(registrar, {
    firstName: 'Simon',
    lastName: 'Kiiza',
    gender: 'male',
    requestedClassId: s1.id,
    guardianName: 'Kiiza Ruth',
    guardianRelationship: 'Guardian',
    guardianPhone: '0773000222',
    consentGiven: true,
  });

  // Expenses: one under the head's threshold (bursar approves) and one above it (waits for the head).
  const small = await finance.submit(teacher, { description: 'Chalk and markers', category: 'stationery', amount: 45000 });
  await finance.bursarApprove(bursar, small.id);
  const large = await finance.submit(hod, { description: 'Biology lab equipment repairs', category: 'repairs', amount: 620000 });
  await finance.bursarApprove(bursar, large.id);

  return { skipped: false, schoolId: sid, accounts: ACCOUNTS };
}

async function main() {
  // The demo seed creates accounts that all share one password. It must never run against a live database:
  // NODE_ENV=production is set on the hosted API, so the seed stops there unless ALLOW_DEMO_SEED=yes is set on purpose.
  if (process.env.NODE_ENV === 'production' && process.env.ALLOW_DEMO_SEED !== 'yes') {
    throw new Error('The demo seed is blocked when NODE_ENV is production. Run it only on a local database.');
  }
  const app = await NestFactory.createApplicationContext(AppModule, { logger: ['error', 'warn'] });
  try {
    const result = await seed(app);
    if (result.skipped) {
      console.log(`The demo school "${DEMO_SCHOOL}" already exists. Nothing changed.`);
    } else {
      console.log(`Seeded "${DEMO_SCHOOL}" (${result.schoolId}).`);
      console.log(`Sign in with any of these, password "${DEMO_PASSWORD}" (demo only):`);
      for (const a of result.accounts ?? []) console.log(`  ${a.role.padEnd(14)} ${a.email}`);
    }
  } finally {
    await app.close();
  }
}

if (require.main === module) {
  main().catch((e) => {
    console.error(e);
    process.exit(1);
  });
}
