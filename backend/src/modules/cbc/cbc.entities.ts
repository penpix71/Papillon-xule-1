import { Column, Entity, Unique } from 'typeorm';
import { TenantBase } from '../../common/base.entity';

// A strand is one learning strand of a subject for one class in one term, for example
// "Listening" under English for P.4A in Term 1. class_id, term_id and learning_area_id point at the school's existing rows.
@Entity('cbc_strands')
@Unique(['schoolId', 'classId', 'termId', 'learningAreaId', 'name'])
export class CbcStrand extends TenantBase {
  @Column({ name: 'class_id', type: 'uuid' })
  classId!: string;

  @Column({ name: 'term_id', type: 'uuid' })
  termId!: string;

  @Column({ name: 'learning_area_id', type: 'uuid' })
  learningAreaId!: string;

  @Column({ type: 'varchar', length: 120 })
  name!: string;

  @Column({ type: 'int', default: 0 })
  ordinal!: number;
}

@Entity('cbc_sub_strands')
@Unique(['schoolId', 'strandId', 'name'])
export class CbcSubStrand extends TenantBase {
  @Column({ name: 'strand_id', type: 'uuid' })
  strandId!: string;

  @Column({ type: 'varchar', length: 160 })
  name!: string;

  @Column({ type: 'int', default: 0 })
  ordinal!: number;
}

export interface ScaleLabel {
  // Short code stored with each rating, for example "ME".
  code: string;
  // What the parent reads on the report.
  label: string;
}

// One row per school. Without one, the default scale in cbc.rules.ts applies.
// labels run from the highest rating to the lowest.
@Entity('cbc_scales')
@Unique(['schoolId'])
export class CbcScale extends TenantBase {
  @Column({ type: 'jsonb' })
  labels!: ScaleLabel[];

  @Column({ name: 'updated_by_user_id', type: 'uuid', nullable: true })
  updatedByUserId!: string | null;
}

// A learner's rating on one sub-strand in one term. A rating is removed by saving it as empty.
@Entity('cbc_ratings')
@Unique(['schoolId', 'learnerId', 'subStrandId', 'termId'])
export class CbcRating extends TenantBase {
  @Column({ name: 'learner_id', type: 'uuid' })
  learnerId!: string;

  @Column({ name: 'sub_strand_id', type: 'uuid' })
  subStrandId!: string;

  @Column({ name: 'term_id', type: 'uuid' })
  termId!: string;

  @Column({ type: 'varchar', length: 8 })
  rating!: string;

  @Column({ name: 'rated_by_user_id', type: 'uuid', nullable: true })
  ratedByUserId!: string | null;
}

// The class teacher's comment on a learner for one term. One per learner per term.
@Entity('cbc_term_comments')
@Unique(['schoolId', 'learnerId', 'termId'])
export class CbcComment extends TenantBase {
  @Column({ name: 'learner_id', type: 'uuid' })
  learnerId!: string;

  @Column({ name: 'term_id', type: 'uuid' })
  termId!: string;

  @Column({ name: 'class_id', type: 'uuid' })
  classId!: string;

  @Column({ type: 'text' })
  comment!: string;

  @Column({ name: 'author_user_id', type: 'uuid', nullable: true })
  authorUserId!: string | null;

  @Column({ name: 'author_name', type: 'varchar', length: 80 })
  authorName!: string;
}
