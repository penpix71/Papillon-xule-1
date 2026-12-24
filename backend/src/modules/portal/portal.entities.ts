import { Column, Entity, Unique } from 'typeorm';
import { TenantBase } from '../../common/base.entity';

// Links a parent's login to a learner. A parent sees only the learners linked to their own account.
@Entity('parent_links')
@Unique(['schoolId', 'userId', 'learnerId'])
export class ParentLink extends TenantBase {
  @Column({ name: 'user_id', type: 'uuid' })
  userId!: string;

  @Column({ name: 'learner_id', type: 'uuid' })
  learnerId!: string;

  @Column({ name: 'linked_by_user_id', type: 'uuid', nullable: true })
  linkedByUserId!: string | null;

  @Column({ name: 'linked_by_name', type: 'varchar', length: 80 })
  linkedByName!: string;
}
