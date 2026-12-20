import { Column, Entity } from 'typeorm';
import { TenantBase } from '../../common/base.entity';

// Outbound SMS. `reference` makes a send idempotent: the same reference is never queued twice.
@Entity('messages')
export class Message extends TenantBase {
  @Column({ name: 'to_phone', type: 'varchar', length: 20 })
  toPhone!: string;

  @Column({ type: 'text' })
  body!: string;

  // queued, sent, delivered, failed, recalled
  @Column({ type: 'varchar', length: 12, default: 'queued' })
  status!: string;

  @Column({ type: 'int', default: 0 })
  attempts!: number;

  @Column({ name: 'last_error', type: 'text', nullable: true })
  lastError!: string | null;

  @Column({ name: 'provider_ref', type: 'varchar', length: 80, nullable: true })
  providerRef!: string | null;

  @Column({ type: 'varchar', length: 120, nullable: true })
  reference!: string | null;

  @Column({ name: 'created_by_user_id', type: 'uuid', nullable: true })
  createdByUserId!: string | null;

  @Column({ name: 'learner_id', type: 'uuid', nullable: true })
  learnerId!: string | null;

  @Column({ name: 'guardian_id', type: 'uuid', nullable: true })
  guardianId!: string | null;

  @Column({ name: 'sent_at', type: 'timestamptz', nullable: true })
  sentAt!: Date | null;

  @Column({ name: 'delivered_at', type: 'timestamptz', nullable: true })
  deliveredAt!: Date | null;
}

// A share is a note from one role to other roles, with a snapshot the sharer wrote.
// Recipients see it in their inbox. They do not get view access to the underlying page.
@Entity('shares')
export class Share extends TenantBase {
  @Column({ name: 'from_user_id', type: 'uuid' })
  fromUserId!: string;

  @Column({ name: 'from_name', type: 'varchar', length: 80 })
  fromName!: string;

  @Column({ type: 'varchar', length: 20 })
  page!: string;

  @Column({ name: 'record_id', type: 'varchar', length: 64, nullable: true })
  recordId!: string | null;

  @Column({ name: 'to_roles', type: 'jsonb' })
  toRoles!: string[];

  @Column({ type: 'varchar', length: 120 })
  title!: string;

  @Column({ type: 'text' })
  body!: string;
}
