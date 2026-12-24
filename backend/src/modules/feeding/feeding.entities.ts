import { Column, Entity, Unique } from 'typeorm';
import { TenantBase } from '../../common/base.entity';

export const MEALS = ['breakfast', 'lunch', 'supper'] as const;
export type Meal = (typeof MEALS)[number];

// What is cooked for one meal on one day. The cost per plate is in whole UGX. Null means not priced yet.
@Entity('feeding_menus')
@Unique(['schoolId', 'onDate', 'meal'])
export class FeedingMenu extends TenantBase {
  @Column({ name: 'on_date', type: 'date' })
  onDate!: string;

  @Column({ type: 'varchar', length: 10 })
  meal!: Meal;

  @Column({ type: 'varchar', length: 300 })
  description!: string;

  @Column({ name: 'cost_per_plate', type: 'int', nullable: true })
  costPerPlate!: number | null;

  @Column({ name: 'recorded_by_user_id', type: 'uuid', nullable: true })
  recordedByUserId!: string | null;

  @Column({ name: 'recorded_by_name', type: 'varchar', length: 80 })
  recordedByName!: string;
}

// How many plates were cooked and how many were served for one meal on one day. Served never exceeds prepared.
@Entity('feeding_servings')
@Unique(['schoolId', 'onDate', 'meal'])
export class FeedingServing extends TenantBase {
  @Column({ name: 'on_date', type: 'date' })
  onDate!: string;

  @Column({ type: 'varchar', length: 10 })
  meal!: Meal;

  @Column({ name: 'plates_prepared', type: 'int' })
  platesPrepared!: number;

  @Column({ name: 'plates_served', type: 'int' })
  platesServed!: number;

  @Column({ type: 'varchar', length: 200, nullable: true })
  note!: string | null;

  @Column({ name: 'recorded_by_user_id', type: 'uuid', nullable: true })
  recordedByUserId!: string | null;

  @Column({ name: 'recorded_by_name', type: 'varchar', length: 80 })
  recordedByName!: string;
}
