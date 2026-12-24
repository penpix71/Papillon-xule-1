import { Column, Entity, Unique } from 'typeorm';
import { TenantBase } from '../../common/base.entity';

// A squad or team, for example "Football, senior boys".
@Entity('sports_teams')
@Unique(['schoolId', 'name'])
export class SportsTeam extends TenantBase {
  @Column({ type: 'varchar', length: 80 })
  name!: string;

  @Column({ type: 'varchar', length: 40 })
  sport!: string;

  @Column({ type: 'varchar', length: 80, nullable: true })
  coach!: string | null;

  @Column({ type: 'text', nullable: true })
  notes!: string | null;
}

// A learner in a team. A learner can be in several teams, but only once in each.
@Entity('sports_members')
@Unique(['schoolId', 'teamId', 'learnerId'])
export class SportsMember extends TenantBase {
  @Column({ name: 'team_id', type: 'uuid' })
  teamId!: string;

  @Column({ name: 'learner_id', type: 'uuid' })
  learnerId!: string;

  @Column({ type: 'varchar', length: 40, nullable: true })
  position!: string | null;
}

// A match or event for a team. The scores are whole goals or points, filled in once the fixture is played.
@Entity('sports_fixtures')
export class SportsFixture extends TenantBase {
  @Column({ name: 'team_id', type: 'uuid' })
  teamId!: string;

  @Column({ type: 'varchar', length: 80 })
  opponent!: string;

  @Column({ type: 'varchar', length: 80, nullable: true })
  venue!: string | null;

  @Column({ name: 'fixture_on', type: 'date' })
  fixtureOn!: string;

  // planned, played, cancelled
  @Column({ type: 'varchar', length: 12, default: 'planned' })
  status!: string;

  @Column({ name: 'our_score', type: 'int', nullable: true })
  ourScore!: number | null;

  @Column({ name: 'their_score', type: 'int', nullable: true })
  theirScore!: number | null;
}
