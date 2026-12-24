import { Column, Entity, Unique } from 'typeorm';
import { TenantBase } from '../../common/base.entity';

// Apparatus, chemicals and consumables kept in the science lab. `quantity` is the stock on the shelf.
@Entity('lab_items')
@Unique(['schoolId', 'name'])
export class LabItem extends TenantBase {
  @Column({ type: 'varchar', length: 120 })
  name!: string;

  // apparatus (returned after use), chemical or consumable (used up)
  @Column({ type: 'varchar', length: 16 })
  category!: string;

  @Column({ type: 'varchar', length: 20 })
  unit!: string;

  @Column({ type: 'int', default: 0 })
  quantity!: number;

  // At or below this level the item is flagged for re-ordering.
  @Column({ name: 'minimum_level', type: 'int', default: 0 })
  minimumLevel!: number;

  @Column({ type: 'varchar', length: 60, nullable: true })
  location!: string | null;

  // Safety note shown on the stock sheet, for example "Corrosive: goggles and gloves".
  @Column({ type: 'text', nullable: true })
  hazard!: string | null;
}

// A practical planned for one class. Apparatus and chemicals are issued to it.
@Entity('lab_practicals')
export class LabPractical extends TenantBase {
  @Column({ name: 'class_id', type: 'uuid' })
  classId!: string;

  @Column({ type: 'varchar', length: 60 })
  subject!: string;

  @Column({ type: 'varchar', length: 120 })
  title!: string;

  @Column({ name: 'practical_on', type: 'date' })
  practicalOn!: string;

  // planned, done, cancelled. Only a planned practical can take items.
  @Column({ type: 'varchar', length: 12, default: 'planned' })
  status!: string;

  @Column({ type: 'text', nullable: true })
  notes!: string | null;

  @Column({ name: 'created_by_name', type: 'varchar', length: 80 })
  createdByName!: string;
}

// Every change to stock, in order. Quantity is signed: issues are negative, receipts, returns and counts move it up or down.
// `balanceAfter` is the stock once the movement is applied, so the log can be checked line by line.
@Entity('lab_movements')
export class LabMovement extends TenantBase {
  @Column({ name: 'item_id', type: 'uuid' })
  itemId!: string;

  @Column({ name: 'practical_id', type: 'uuid', nullable: true })
  practicalId!: string | null;

  // receive, issue, return, count
  @Column({ type: 'varchar', length: 10 })
  kind!: string;

  @Column({ type: 'int' })
  quantity!: number;

  @Column({ name: 'balance_after', type: 'int' })
  balanceAfter!: number;

  @Column({ type: 'text', nullable: true })
  note!: string | null;

  @Column({ name: 'by_name', type: 'varchar', length: 80 })
  byName!: string;

  @Column({ name: 'moved_on', type: 'date' })
  movedOn!: string;
}
