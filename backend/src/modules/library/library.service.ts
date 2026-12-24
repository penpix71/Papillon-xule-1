import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { FindOptionsWhere, ILike, In, IsNull, LessThan, Not, Repository } from 'typeorm';
import { AuditService } from '../../common/audit/audit.service';
import { Actor } from '../../common/decorators';
import { renderPdf } from '../../common/pdf';
import { Perm, requirePermission } from '../../common/permissions';
import { todayIso } from '../../common/util';
import { MessagingService } from '../messaging/messaging.service';
import { SchoolService } from '../school/school.service';
import { Guardian, Learner } from '../learners/learner.entities';
import { User } from '../users/user.entities';
import { LibraryBook, LibraryLoan } from './library.entities';
import { pdfHeading, pdfTable } from './library.pdf';
import { CreateBookDto, IssueDto, LOAN_STATUSES, LoanStatus, OverdueMessageDto, ReturnDto, ShareRecordDto, UpdateBookDto } from './dto';

const DAY_MS = 86_400_000;

// Search text is matched as typed, so % and _ are escaped.
const escapeLike = (s: string) => s.replace(/[\\%_]/g, '\\$&');

function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(to) - Date.parse(from)) / DAY_MS);
}

// CSV cell: quoted when it holds a comma, quote or line break.
const csvCell = (v: unknown) => {
  const s = v === null || v === undefined ? '' : String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

@Injectable()
export class LibraryService {
  constructor(
    @InjectRepository(LibraryBook) private readonly books: Repository<LibraryBook>,
    @InjectRepository(LibraryLoan) private readonly loans: Repository<LibraryLoan>,
    @InjectRepository(Learner) private readonly learners: Repository<Learner>,
    @InjectRepository(Guardian) private readonly guardians: Repository<Guardian>,
    @InjectRepository(User) private readonly users: Repository<User>,
    private readonly school: SchoolService,
    private readonly audit: AuditService,
    private readonly messaging: MessagingService,
  ) {}

  // ---- Catalogue -------------------------------------------------------

  private bookView(b: LibraryBook) {
    return { ...b, available: b.copies - b.copiesOut };
  }

  private async findBook(schoolId: string, id: string): Promise<LibraryBook> {
    const row = await this.books.findOne({ where: { id, schoolId } });
    if (!row) throw new NotFoundException('Book not found');
    return row;
  }

  async listBooks(actor: Actor, q?: string) {
    requirePermission(actor, Perm.library.view);
    const qb = this.books.createQueryBuilder('b').where('b.schoolId = :schoolId', { schoolId: actor.schoolId });
    const term = q?.trim();
    if (term) qb.andWhere('(b.title ILIKE :q OR b.author ILIKE :q OR b.isbn ILIKE :q)', { q: `%${escapeLike(term)}%` });
    const rows = await qb.orderBy('b.title', 'ASC').getMany();
    return rows.map((b) => this.bookView(b));
  }

  async createBook(actor: Actor, dto: CreateBookDto) {
    requirePermission(actor, Perm.library.edit);
    return this.books.manager.transaction(async (m) => {
      const row = await m.getRepository(LibraryBook).save(
        m.getRepository(LibraryBook).create({
          schoolId: actor.schoolId,
          title: dto.title.trim(),
          author: dto.author.trim(),
          isbn: dto.isbn?.trim() || null,
          copies: dto.copies,
          copiesOut: 0,
          shelf: dto.shelf.trim(),
        }),
      );
      await this.audit.record(actor, { action: 'create', table: 'library_books', recordId: row.id, newValue: { title: row.title, copies: row.copies, shelf: row.shelf } }, m);
      return this.bookView(row);
    });
  }

  async updateBook(actor: Actor, id: string, dto: UpdateBookDto) {
    requirePermission(actor, Perm.library.edit);
    return this.books.manager.transaction(async (m) => {
      const repo = m.getRepository(LibraryBook);
      const row = await repo.findOne({ where: { id, schoolId: actor.schoolId }, lock: { mode: 'pessimistic_write' } });
      if (!row) throw new NotFoundException('Book not found');
      // Copies on loan cannot be removed from the total.
      if (dto.copies != null && dto.copies < row.copiesOut) {
        throw new ConflictException(`${row.copiesOut} cop${row.copiesOut === 1 ? 'y is' : 'ies are'} on loan, so the total cannot go below ${row.copiesOut}.`);
      }
      const before = { title: row.title, author: row.author, isbn: row.isbn, copies: row.copies, shelf: row.shelf };
      if (dto.title != null) row.title = dto.title.trim();
      if (dto.author != null) row.author = dto.author.trim();
      if (dto.isbn != null) row.isbn = dto.isbn.trim() || null;
      if (dto.copies != null) row.copies = dto.copies;
      if (dto.shelf != null) row.shelf = dto.shelf.trim();
      const saved = await repo.save(row);
      await this.audit.record(actor, { action: 'update', table: 'library_books', recordId: id, oldValue: before, newValue: { title: saved.title, author: saved.author, isbn: saved.isbn, copies: saved.copies, shelf: saved.shelf } }, m);
      return this.bookView(saved);
    });
  }

  async exportBooksCsv(actor: Actor): Promise<string> {
    requirePermission(actor, Perm.library.save);
    const rows = await this.books.find({ where: { schoolId: actor.schoolId }, order: { title: 'ASC' } });
    const header = ['title', 'author', 'isbn', 'shelf', 'copies', 'on_loan', 'available'];
    const lines = rows.map((b) =>
      [b.title, b.author, b.isbn ?? '', b.shelf, b.copies, b.copiesOut, b.copies - b.copiesOut].map(csvCell).join(','),
    );
    await this.audit.record(actor, { action: 'generate', table: 'library_books', newValue: { export: 'csv', rows: rows.length } });
    return [header.join(','), ...lines].join('\n') + '\n';
  }

  async shareBook(actor: Actor, id: string, dto: ShareRecordDto) {
    requirePermission(actor, Perm.library.share);
    const b = await this.findBook(actor.schoolId, id);
    const body = [
      `${b.title} by ${b.author}`,
      `Shelf ${b.shelf} · ${b.copies - b.copiesOut} of ${b.copies} copies free`,
      b.isbn ? `ISBN ${b.isbn}` : '',
    ]
      .filter(Boolean)
      .join('\n')
      .slice(0, 2000);
    // messaging.share records the share in the audit log and checks the page's share and view actions.
    return this.messaging.share(actor, { page: 'library', recordId: id, toRoles: dto.toRoles, title: dto.title, body });
  }

  // ---- Borrowers -------------------------------------------------------

  // Active learners and active staff accounts matching the search text. Names only, no contact details.
  async borrowers(actor: Actor, q: string) {
    requirePermission(actor, Perm.library.view);
    const term = (q ?? '').trim();
    if (term.length < 2) return { learners: [], staff: [] };
    const like = ILike(`%${escapeLike(term)}%`);
    const [pupils, staff] = await Promise.all([
      this.learners.find({
        where: [
          { schoolId: actor.schoolId, status: 'active', firstName: like },
          { schoolId: actor.schoolId, status: 'active', lastName: like },
          { schoolId: actor.schoolId, status: 'active', admissionNo: like },
        ],
        order: { lastName: 'ASC' },
        take: 15,
      }),
      this.users.find({ where: { schoolId: actor.schoolId, status: 'active', fullName: like }, order: { fullName: 'ASC' }, take: 15 }),
    ]);
    return {
      learners: pupils.map((p) => ({ id: p.id, name: `${p.firstName} ${p.lastName}`, admissionNo: p.admissionNo })),
      staff: staff.map((u) => ({ id: u.id, name: u.fullName })),
    };
  }

  // ---- Loans -----------------------------------------------------------

  // Adds the book title, the borrower's name and whether the loan is overdue today.
  private async loanViews(schoolId: string, rows: LibraryLoan[]) {
    const today = todayIso();
    const ids = (pick: (r: LibraryLoan) => string | null) => [...new Set(rows.map(pick).filter((x): x is string => !!x))];
    const bookIds = ids((r) => r.bookId);
    const learnerIds = ids((r) => r.learnerId);
    const userIds = ids((r) => r.userId);
    const [books, pupils, staff] = await Promise.all([
      bookIds.length ? this.books.find({ where: { schoolId, id: In(bookIds) } }) : Promise.resolve([] as LibraryBook[]),
      learnerIds.length ? this.learners.find({ where: { schoolId, id: In(learnerIds) } }) : Promise.resolve([] as Learner[]),
      userIds.length ? this.users.find({ where: { schoolId, id: In(userIds) } }) : Promise.resolve([] as User[]),
    ]);
    const bookMap = new Map(books.map((b) => [b.id, b]));
    const pupilMap = new Map(pupils.map((p) => [p.id, p]));
    const staffMap = new Map(staff.map((u) => [u.id, u]));
    return rows.map((r) => {
      const book = bookMap.get(r.bookId);
      const pupil = r.learnerId ? pupilMap.get(r.learnerId) : undefined;
      const member = r.userId ? staffMap.get(r.userId) : undefined;
      const overdue = r.returnedOn === null && r.dueOn < today;
      return {
        ...r,
        bookTitle: book?.title ?? '',
        borrowerKind: r.learnerId ? 'learner' : 'staff',
        borrowerName: pupil ? `${pupil.firstName} ${pupil.lastName}` : member?.fullName ?? '',
        admissionNo: pupil?.admissionNo ?? null,
        overdue,
        daysLate: overdue ? daysBetween(r.dueOn, today) : 0,
      };
    });
  }

  async listLoans(actor: Actor, opts: { status?: string; overdue?: boolean }) {
    requirePermission(actor, Perm.library.view);
    const status: LoanStatus = (opts.status ?? 'open') as LoanStatus;
    if (!LOAN_STATUSES.includes(status)) throw new BadRequestException('Status must be open, returned or all');
    const where: FindOptionsWhere<LibraryLoan> = { schoolId: actor.schoolId };
    if (status === 'open') where.returnedOn = IsNull();
    if (status === 'returned') where.returnedOn = Not(IsNull());
    const rows = await this.loans.find({ where, order: { issuedOn: 'DESC' }, take: 500 });
    const views = await this.loanViews(actor.schoolId, rows);
    return opts.overdue ? views.filter((v) => v.overdue) : views;
  }

  // Lends one copy. The book row is locked, so two issues can never take the last copy.
  async issue(actor: Actor, dto: IssueDto) {
    requirePermission(actor, Perm.library.issue);
    if (!!dto.learnerId === !!dto.userId) throw new BadRequestException('Choose one borrower: a learner or a staff member');
    const issuedOn = dto.issuedOn ?? todayIso();
    if (dto.dueOn < issuedOn) throw new BadRequestException('The due date cannot be before the issue date');
    return this.books.manager.transaction(async (m) => {
      const book = await m.getRepository(LibraryBook).findOne({ where: { id: dto.bookId, schoolId: actor.schoolId }, lock: { mode: 'pessimistic_write' } });
      if (!book) throw new NotFoundException('Book not found');
      if (book.copies - book.copiesOut < 1) throw new ConflictException(`No copies of "${book.title}" are free to lend.`);

      if (dto.learnerId) {
        const pupil = await m.getRepository(Learner).findOne({ where: { id: dto.learnerId, schoolId: actor.schoolId } });
        if (!pupil) throw new NotFoundException('Learner not found');
        if (pupil.status !== 'active') throw new ConflictException('Only active learners can borrow books');
      }
      if (dto.userId) {
        const member = await m.getRepository(User).findOne({ where: { id: dto.userId, schoolId: actor.schoolId } });
        if (!member) throw new NotFoundException('Staff member not found');
        if (member.status !== 'active') throw new ConflictException('Only active staff accounts can borrow books');
      }

      const sameBorrower = dto.learnerId ? { learnerId: dto.learnerId } : { userId: dto.userId };
      const already = await m.getRepository(LibraryLoan).findOne({
        where: { schoolId: actor.schoolId, bookId: book.id, returnedOn: IsNull(), ...sameBorrower },
      });
      if (already) throw new ConflictException('This borrower already has a copy of this book out');

      const loan = await m.getRepository(LibraryLoan).save(
        m.getRepository(LibraryLoan).create({
          schoolId: actor.schoolId,
          bookId: book.id,
          learnerId: dto.learnerId ?? null,
          userId: dto.userId ?? null,
          issuedOn,
          dueOn: dto.dueOn,
          returnedOn: null,
          issuedByUserId: actor.userId,
          issuedByName: actor.name,
        }),
      );
      book.copiesOut += 1;
      await m.getRepository(LibraryBook).save(book);
      await this.audit.record(actor, { action: 'create', table: 'library_loans', recordId: loan.id, newValue: { bookId: book.id, ...sameBorrower, issuedOn, dueOn: dto.dueOn } }, m);
      return loan;
    });
  }

  // Books come back here. A second return for the same loan is refused.
  async returnLoan(actor: Actor, id: string, dto: ReturnDto) {
    requirePermission(actor, Perm.library.issue);
    return this.books.manager.transaction(async (m) => {
      const loan = await m.getRepository(LibraryLoan).findOne({ where: { id, schoolId: actor.schoolId }, lock: { mode: 'pessimistic_write' } });
      if (!loan) throw new NotFoundException('Loan not found');
      if (loan.returnedOn) throw new ConflictException('This book has already been returned');
      const returnedOn = dto.returnedOn ?? todayIso();
      if (returnedOn < loan.issuedOn) throw new BadRequestException('The return date cannot be before the issue date');
      const book = await m.getRepository(LibraryBook).findOne({ where: { id: loan.bookId, schoolId: actor.schoolId }, lock: { mode: 'pessimistic_write' } });
      if (!book) throw new NotFoundException('Book not found');
      book.copiesOut = Math.max(0, book.copiesOut - 1);
      loan.returnedOn = returnedOn;
      await m.getRepository(LibraryBook).save(book);
      const saved = await m.getRepository(LibraryLoan).save(loan);
      await this.audit.record(actor, { action: 'return', table: 'library_loans', recordId: id, oldValue: { returnedOn: null }, newValue: { returnedOn } }, m);
      return saved;
    });
  }

  // Texts the guardians of learners with overdue books. Staff loans are not texted (no guardian).
  // The reference holds the loan, guardian and day, so pressing the button twice in a day queues nothing new.
  async sendOverdueReminders(actor: Actor, dto: OverdueMessageDto) {
    requirePermission(actor, Perm.library.message);
    const today = todayIso();
    const { name: schoolName } = await this.school.getSchool(actor.schoolId);
    const where: FindOptionsWhere<LibraryLoan> = { schoolId: actor.schoolId, returnedOn: IsNull(), dueOn: LessThan(today) };
    if (dto.loanIds?.length) where.id = In(dto.loanIds);
    const views = await this.loanViews(actor.schoolId, await this.loans.find({ where }));

    let queued = 0;
    let learnerLoans = 0;
    let staffLoans = 0;
    let noContact = 0;
    let badPhone = 0;
    for (const v of views) {
      if (!v.learnerId) {
        staffLoans += 1;
        continue;
      }
      learnerLoans += 1;
      const guardians = await this.guardians.find({ where: { schoolId: actor.schoolId, learnerId: v.learnerId, receivesSms: true } });
      const sent = new Set<string>();
      const withPhone = guardians.filter((g) => g.phone);
      if (!withPhone.length) noContact += 1;
      const firstName = v.borrowerName.split(' ')[0] || 'your child';
      const body = `${schoolName}: "${v.bookTitle}" borrowed by ${firstName} was due on ${v.dueOn}. Please return it to the library. Thank you.`.slice(0, 480);
      for (const g of withPhone) {
        // Siblings share a phone. Send each number once per loan.
        if (sent.has(g.phone as string)) continue;
        sent.add(g.phone as string);
        try {
          await this.messaging.queue(actor.schoolId, {
            to: g.phone as string,
            body,
            reference: `library-overdue:${v.id}:${g.id}:${today}`,
            learnerId: v.learnerId,
            guardianId: g.id,
            createdByUserId: actor.userId,
          });
          queued += 1;
        } catch (e) {
          if (e instanceof BadRequestException) badPhone += 1;
          else throw e;
        }
      }
    }
    await this.audit.record(actor, { action: 'send', table: 'library_loans', recordId: null, newValue: { overdue: views.length, queued, learnerLoans, staffLoans, noContact, badPhone } });
    const parts = [`Queued ${queued} reminder${queued === 1 ? '' : 's'} for ${learnerLoans} overdue learner loan${learnerLoans === 1 ? '' : 's'}.`];
    if (staffLoans) parts.push(`${staffLoans} staff loan${staffLoans === 1 ? ' is' : 's are'} not texted.`);
    if (noContact) parts.push(`${noContact} had no guardian set to receive texts.`);
    if (badPhone) parts.push(`${badPhone} guardian number${badPhone === 1 ? ' is' : 's are'} not valid.`);
    return { queued, message: parts.join(' ') };
  }

  async overduePdf(actor: Actor): Promise<Buffer> {
    requirePermission(actor, Perm.library.print);
    const today = todayIso();
    const school = await this.school.getSchool(actor.schoolId);
    const rows = await this.loanViews(
      actor.schoolId,
      await this.loans.find({ where: { schoolId: actor.schoolId, returnedOn: IsNull(), dueOn: LessThan(today) }, order: { dueOn: 'ASC' } }),
    );
    await this.audit.record(actor, { action: 'generate', table: 'library_loans', newValue: { report: 'overdue', rows: rows.length } });
    return renderPdf((doc) => {
      pdfHeading(doc, school.name, 'Overdue library books', `As at ${today} · ${rows.length} overdue`);
      pdfTable(
        doc,
        [
          { label: 'Borrower', width: 150 },
          { label: 'Book', width: 200 },
          { label: 'Due', width: 80 },
          { label: 'Days late', width: 60, align: 'right' },
        ],
        rows.map((r) => [r.borrowerName, r.bookTitle, r.dueOn, String(r.daysLate)]),
      );
    });
  }
}
