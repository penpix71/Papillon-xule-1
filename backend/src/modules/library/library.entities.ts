import { Column, Entity, Unique } from 'typeorm';
import { TenantBase } from '../../common/base.entity';

// A title on the catalogue. `copiesOut` counts copies on loan, so the shelf count is copies minus copiesOut.
// The count is changed inside a transaction that locks the book row, so two issues never take the last copy.
@Entity('library_books')
export class LibraryBook extends TenantBase {
  @Column({ type: 'varchar', length: 160 })
  title!: string;

  @Column({ type: 'varchar', length: 120 })
  author!: string;

  @Column({ type: 'varchar', length: 20, nullable: true })
  isbn!: string | null;

  @Column({ type: 'int' })
  copies!: number;

  @Column({ name: 'copies_out', type: 'int', default: 0 })
  copiesOut!: number;

  @Column({ type: 'varchar', length: 40 })
  shelf!: string;
}

// One copy lent to one borrower. The borrower is a learner or a staff user, never both.
// returnedOn stays empty until the book comes back.
@Entity('library_loans')
export class LibraryLoan extends TenantBase {
  @Column({ name: 'book_id', type: 'uuid' })
  bookId!: string;

  @Column({ name: 'learner_id', type: 'uuid', nullable: true })
  learnerId!: string | null;

  @Column({ name: 'user_id', type: 'uuid', nullable: true })
  userId!: string | null;

  @Column({ name: 'issued_on', type: 'date' })
  issuedOn!: string;

  @Column({ name: 'due_on', type: 'date' })
  dueOn!: string;

  @Column({ name: 'returned_on', type: 'date', nullable: true })
  returnedOn!: string | null;

  @Column({ name: 'issued_by_user_id', type: 'uuid', nullable: true })
  issuedByUserId!: string | null;

  @Column({ name: 'issued_by_name', type: 'varchar', length: 80 })
  issuedByName!: string;
}
