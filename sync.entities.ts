import { Column, Entity, Unique } from 'typeorm';
import { TenantBase } from '../../common/base.entity';

// One receipt per item the device sent. Sending the same clientId again returns the stored outcome.
@Entity('sync_receipts')
@Unique(['schoolId', 'clientId'])
export class SyncReceipt extends TenantBase {
  @Column({ name: 'client_id', type: 'varchar', length: 80 })
  clientId!: string;

  @Column({ type: 'varchar', length: 12 })
  kind!: string;

  @Column({ type: 'jsonb' })
  outcome!: Record<string, unknown>;

  @Column({ name: 'user_id', type: 'uuid' })
  userId!: string;
}
