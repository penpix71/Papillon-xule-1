import { Column, Entity } from 'typeorm';
import { TenantBase } from '../../common/base.entity';

// Incident types and decision types are school policy defaults. The school can ask for others by changing this list.
export const INCIDENT_TYPES: Record<string, string> = {
  lateness: 'Lateness',
  absence: 'Unexplained absence',
  fighting: 'Fighting',
  bullying: 'Bullying',
  theft: 'Theft',
  substance: 'Substance misuse',
  disrespect: 'Disrespect',
  academic_dishonesty: 'Academic dishonesty',
  property_damage: 'Damage to property',
  other: 'Other',
};

export const ACTION_TYPES: Record<string, string> = {
  warning: 'Warning',
  detention: 'Detention',
  community_service: 'Community service',
  parent_meeting: 'Parent meeting',
  suspension: 'Suspension',
  counselling_referral: 'Referred for counselling',
  no_action: 'No action',
  other: 'Other',
};

export type IncidentStatus = 'open' | 'actioned' | 'voided';

// A behaviour incident about one learner. Incidents are never hard-deleted: a void keeps the record and its reason.
@Entity('discipline_incidents')
export class DisciplineIncident extends TenantBase {
  @Column({ name: 'learner_id', type: 'uuid' })
  learnerId!: string;

  @Column({ name: 'occurred_on', type: 'date' })
  occurredOn!: string;

  @Column({ type: 'varchar', length: 32 })
  type!: string;

  @Column({ type: 'text' })
  description!: string;

  @Column({ name: 'reported_by_name', type: 'varchar', length: 80 })
  reportedByName!: string;

  @Column({ name: 'reported_by_user_id', type: 'uuid', nullable: true })
  reportedByUserId!: string | null;

  // open: no decision yet. actioned: at least one decision. voided: kept on record, no longer counted.
  @Column({ type: 'varchar', length: 12, default: 'open' })
  status!: IncidentStatus;

  @Column({ name: 'voided_at', type: 'timestamptz', nullable: true })
  voidedAt!: Date | null;

  @Column({ name: 'voided_by_user_id', type: 'uuid', nullable: true })
  voidedByUserId!: string | null;

  @Column({ name: 'voided_by_name', type: 'varchar', length: 80, nullable: true })
  voidedByName!: string | null;

  @Column({ name: 'void_reason', type: 'text', nullable: true })
  voidReason!: string | null;
}

// A decision or sanction on an incident. Only holders of discipline.decide can record one. Decisions are not deleted.
@Entity('discipline_actions')
export class DisciplineAction extends TenantBase {
  @Column({ name: 'incident_id', type: 'uuid' })
  incidentId!: string;

  @Column({ name: 'learner_id', type: 'uuid' })
  learnerId!: string;

  @Column({ name: 'action_type', type: 'varchar', length: 32 })
  actionType!: string;

  @Column({ name: 'decided_on', type: 'date' })
  decidedOn!: string;

  @Column({ type: 'text', nullable: true })
  notes!: string | null;

  @Column({ name: 'decided_by_user_id', type: 'uuid', nullable: true })
  decidedByUserId!: string | null;

  @Column({ name: 'decided_by_name', type: 'varchar', length: 80 })
  decidedByName!: string;
}
