import { Column, Entity } from 'typeorm';
import { TenantBase } from '../../common/base.entity';

// Confidential counselling notes. Only the counsellor and the head teacher can see them (RESTRICTED in permissions.ts).
// Audit rows for these notes never hold the note text: they record only that a note was created or changed, or was read or printed.
@Entity('counselling_notes')
export class CounsellingNote extends TenantBase {
  @Column({ name: 'learner_id', type: 'uuid' })
  learnerId!: string;

  @Column({ name: 'noted_on', type: 'date' })
  notedOn!: string;

  @Column({ type: 'text' })
  body!: string;

  @Column({ name: 'author_user_id', type: 'uuid', nullable: true })
  authorUserId!: string | null;

  @Column({ name: 'author_name', type: 'varchar', length: 80 })
  authorName!: string;
}
