import { Column, Entity, Unique } from 'typeorm';
import { TenantBase } from '../../common/base.entity';

@Entity('learners')
@Unique(['schoolId', 'admissionNo'])
export class Learner extends TenantBase {
  @Column({ name: 'admission_no', type: 'varchar', length: 24 })
  admissionNo!: string;

  @Column({ name: 'first_name', type: 'varchar', length: 40 })
  firstName!: string;

  @Column({ name: 'last_name', type: 'varchar', length: 40 })
  lastName!: string;

  @Column({ name: 'other_names', type: 'varchar', length: 60, nullable: true })
  otherNames!: string | null;

  @Column({ type: 'varchar', length: 6 })
  gender!: 'female' | 'male';

  @Column({ name: 'date_of_birth', type: 'date', nullable: true })
  dateOfBirth!: string | null;

  @Column({ name: 'class_id', type: 'uuid', nullable: true })
  classId!: string | null;

  @Column({ type: 'boolean', default: false })
  boarding!: boolean;

  // active, transferred, left, graduated
  @Column({ type: 'varchar', length: 16, default: 'active' })
  status!: string;

  @Column({ name: 'previous_school', type: 'varchar', length: 120, nullable: true })
  previousSchool!: string | null;

  @Column({ name: 'enrolled_on', type: 'date' })
  enrolledOn!: string;
}

@Entity('guardians')
export class Guardian extends TenantBase {
  @Column({ name: 'learner_id', type: 'uuid' })
  learnerId!: string;

  @Column({ type: 'varchar', length: 80 })
  name!: string;

  @Column({ type: 'varchar', length: 30 })
  relationship!: string;

  // Stored in +256 format.
  @Column({ type: 'varchar', length: 20, nullable: true })
  phone!: string | null;

  @Column({ type: 'varchar', length: 120, nullable: true })
  email!: string | null;

  @Column({ name: 'is_primary', type: 'boolean', default: false })
  isPrimary!: boolean;

  @Column({ name: 'receives_sms', type: 'boolean', default: true })
  receivesSms!: boolean;
}

// Health data. Only roles with medical.read can see it. Every read is logged.
@Entity('learner_medical')
@Unique(['schoolId', 'learnerId'])
export class LearnerMedical extends TenantBase {
  @Column({ name: 'learner_id', type: 'uuid' })
  learnerId!: string;

  @Column({ name: 'blood_group', type: 'varchar', length: 6, nullable: true })
  bloodGroup!: string | null;

  @Column({ type: 'text', nullable: true })
  allergies!: string | null;

  @Column({ type: 'text', nullable: true })
  conditions!: string | null;

  @Column({ type: 'text', nullable: true })
  medication!: string | null;

  @Column({ name: 'emergency_contact_name', type: 'varchar', length: 80, nullable: true })
  emergencyContactName!: string | null;

  @Column({ name: 'emergency_contact_phone', type: 'varchar', length: 20, nullable: true })
  emergencyContactPhone!: string | null;

  @Column({ type: 'text', nullable: true })
  notes!: string | null;
}

// Recorded at admission, with the date. Required by the Uganda Data Protection and Privacy Act 2019.
@Entity('parent_consents')
export class ParentConsent extends TenantBase {
  @Column({ name: 'learner_id', type: 'uuid' })
  learnerId!: string;

  @Column({ name: 'guardian_id', type: 'uuid' })
  guardianId!: string;

  @Column({ name: 'consent_type', type: 'varchar', length: 40, default: 'data_processing' })
  consentType!: string;

  @Column({ name: 'consented_on', type: 'date' })
  consentedOn!: string;

  @Column({ name: 'recorded_by_user_id', type: 'uuid', nullable: true })
  recordedByUserId!: string | null;

  @Column({ name: 'recorded_by_name', type: 'varchar', length: 80 })
  recordedByName!: string;
}
