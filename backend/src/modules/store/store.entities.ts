import { Column, Entity, Unique } from 'typeorm';
import { TenantBase } from '../../common/base.entity';

// A stock line in the school store. Money is whole UGX. `unitCost` is the weighted average of what was received.
@Entity('store_items')
@Unique(['schoolId', 'name'])
export class StoreItem extends TenantBase {
  @Column({ type: 'varchar', length: 120 })
  name!: string;

  @Column({ type: 'varchar', length: 40, nullable: true })
  category!: string | null;

  @Column({ type: 'varchar', length: 20 })
  unit!: string;

  @Column({ type: 'int', default: 0 })
  quantity!: number;

  // At or below this level the item is flagged for re-ordering.
  @Column({ name: 'reorder_level', type: 'int', default: 0 })
  reorderLevel!: number;

  @Column({ name: 'unit_cost', type: 'int', default: 0 })
  unitCost!: number;
}

export interface RequisitionLine {
  itemId: string;
  name: string;
  unit: string;
  quantity: number;
}

// A department's request for goods. Stock only moves when the bursar or head teacher approves it.
@Entity('store_requisitions')
export class StoreRequisition extends TenantBase {
  @Column({ name: 'requisition_no', type: 'varchar', length: 24 })
  requisitionNo!: string;

  @Column({ type: 'varchar', length: 60 })
  department!: string;

  @Column({ type: 'text', nullable: true })
  note!: string | null;

  @Column({ name: 'requested_by_user_id', type: 'uuid', nullable: true })
  requestedByUserId!: string | null;

  @Column({ name: 'requested_by_name', type: 'varchar', length: 80 })
  requestedByName!: string;

  @Column({ name: 'requested_on', type: 'date' })
  requestedOn!: string;

  // pending, approved, rejected
  @Column({ type: 'varchar', length: 10, default: 'pending' })
  status!: string;

  @Column({ type: 'jsonb' })
  lines!: RequisitionLine[];

  @Column({ name: 'decided_by_user_id', type: 'uuid', nullable: true })
  decidedByUserId!: string | null;

  @Column({ name: 'decided_by_name', type: 'varchar', length: 80, nullable: true })
  decidedByName!: string | null;

  @Column({ name: 'decided_on', type: 'date', nullable: true })
  decidedOn!: string | null;

  @Column({ name: 'decision_note', type: 'text', nullable: true })
  decisionNote!: string | null;
}

// Every change to stock. Quantity is signed: receipts are positive, issues and write-downs negative.
// `reference` holds the supplier and delivery note for receipts, or the requisition number for issues.
@Entity('store_movements')
export class StoreMovement extends TenantBase {
  @Column({ name: 'item_id', type: 'uuid' })
  itemId!: string;

  @Column({ name: 'requisition_id', type: 'uuid', nullable: true })
  requisitionId!: string | null;

  // receive, issue, adjust
  @Column({ type: 'varchar', length: 10 })
  kind!: string;

  @Column({ type: 'int' })
  quantity!: number;

  @Column({ name: 'unit_cost', type: 'int', nullable: true })
  unitCost!: number | null;

  @Column({ name: 'balance_after', type: 'int' })
  balanceAfter!: number;

  @Column({ type: 'varchar', length: 120, nullable: true })
  reference!: string | null;

  @Column({ type: 'text', nullable: true })
  note!: string | null;

  @Column({ name: 'by_name', type: 'varchar', length: 80 })
  byName!: string;

  @Column({ name: 'moved_on', type: 'date' })
  movedOn!: string;
}
