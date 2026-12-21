import { Column, Entity, Unique } from 'typeorm';
import { TenantBase } from '../../common/base.entity';

export interface RequiredDocuments {
  birth_certificate: boolean;
  previous_report: boolean;
  passport_photo: boolean;
}

// documents_pending -> ready (all documents in) -> approved (learner created) | rejected | withdrawn
@Entity('applications')
@Unique(['schoolId', 'applicationNo'])
export class Application extends TenantBase {
  @Column({ name: 'application_no', type: 'varchar', length: 24 })
  applicationNo!: string;

  @Column({ name: 'first_name', type: 'varchar', length: 40 })
  firstName!: string;

  @Column({ name: 'last_name', type: 'varchar', length: 40 })
  lastName!: string;

  @Column({ type: 'varchar', length: 6 })
  gender!: 'female' | 'male';

  @Column({ name: 'date_of_birth', type: 'date', nullable: true })
  dateOfBirth!: string | null;

  @Column({ name: 'requested_class_id', type: 'uuid' })
  requestedClassId!: string;

  @Column({ type: 'boolean', default: false })
  boarding!: boolean;

  @Column({ name: 'previous_school', type: 'varchar', length: 120, nullable: true })
  previousSchool!: string | null;

  @Column({ name: 'guardian_name', type: 'varchar', length: 80 })
  guardianName!: string;

  @Column({ name: 'guardian_relationship', type: 'varchar', length: 30 })
  guardianRelationship!: string;

  @Column({ name: 'guardian_phone', type: 'varchar', length: 20 })
  guardianPhone!: string;

  @Column({ name: 'guardian_email', type: 'varchar', length: 120, nullable: true })
  guardianEmail!: string | null;

  @Column({ name: 'consent_given', type: 'boolean' })
  consentGiven!: boolean;

  @Column({ name: 'consent_on', type: 'date' })
  consentOn!: string;

  @Column({ type: 'jsonb' })
  documents!: RequiredDocuments;

  @Column({ type: 'varchar', length: 20, default: 'documents_pending' })
  status!: 'documents_pending' | 'ready' | 'approved' | 'rejected' | 'withdrawn';

  @Column({ type: 'text', nullable: true })
  reason!: string | null;

  @Column({ name: 'learner_id', type: 'uuid', nullable: true })
  learnerId!: string | null;

  @Column({ name: 'decided_by_user_id', type: 'uuid', nullable: true })
  decidedByUserId!: string | null;

  @Column({ name: 'decided_at', type: 'timestamptz', nullable: true })
  decidedAt!: Date | null;
}
