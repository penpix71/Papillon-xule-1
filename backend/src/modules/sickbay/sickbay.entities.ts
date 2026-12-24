import { Column, Entity, Index } from 'typeorm';
import { decimalTransformer, TenantBase } from '../../common/base.entity';

export const SICKBAY_OUTCOMES = ['returned_to_class', 'sent_home', 'referred'] as const;
export type SickbayOutcome = (typeof SICKBAY_OUTCOMES)[number];

// One learner's visit to the sick bay. Health data: every read is logged, and the audit row never holds the complaint text.
@Entity('sickbay_visits')
@Index(['schoolId', 'learnerId'])
@Index(['schoolId', 'visitedOn'])
export class SickbayVisit extends TenantBase {
  @Column({ name: 'learner_id', type: 'uuid' })
  learnerId!: string;

  @Column({ name: 'visited_on', type: 'date' })
  visitedOn!: string;

  @Column({ type: 'varchar', length: 300 })
  complaint!: string;

  // Celsius, one decimal place. Optional.
  @Column({ name: 'temperature_c', type: 'numeric', precision: 4, scale: 1, nullable: true, transformer: decimalTransformer })
  temperatureC!: number | null;

  @Column({ type: 'text', nullable: true })
  treatment!: string | null;

  // open = in the sick bay now; discharged = the visit is over.
  @Column({ type: 'varchar', length: 12, default: 'open' })
  status!: 'open' | 'discharged';

  @Column({ type: 'varchar', length: 20, nullable: true })
  outcome!: SickbayOutcome | null;

  @Column({ name: 'discharged_on', type: 'date', nullable: true })
  dischargedOn!: string | null;

  @Column({ name: 'recorded_by_user_id', type: 'uuid', nullable: true })
  recordedByUserId!: string | null;

  @Column({ name: 'recorded_by_name', type: 'varchar', length: 80 })
  recordedByName!: string;
}
