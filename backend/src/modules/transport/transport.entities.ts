import { Column, Entity, Index, Unique } from 'typeorm';
import { TenantBase } from '../../common/base.entity';

// A school bus or van route. Fees for transport are not part of this build.
@Entity('transport_routes')
@Unique(['schoolId', 'name'])
export class TransportRoute extends TenantBase {
  @Column({ type: 'varchar', length: 60 })
  name!: string;

  @Column({ name: 'vehicle_reg', type: 'varchar', length: 20 })
  vehicleReg!: string;

  @Column({ name: 'driver_name', type: 'varchar', length: 80 })
  driverName!: string;

  // Stored in +256 format.
  @Column({ name: 'driver_phone', type: 'varchar', length: 20, nullable: true })
  driverPhone!: string | null;

  @Column({ type: 'int' })
  capacity!: number;

  // An inactive route takes no new riders. Its existing riders stay on record.
  @Column({ type: 'boolean', default: true })
  active!: boolean;
}

// A pick-up point on a route, in order.
@Entity('transport_stops')
@Unique(['schoolId', 'routeId', 'name'])
export class TransportStop extends TenantBase {
  @Column({ name: 'route_id', type: 'uuid' })
  routeId!: string;

  @Column({ type: 'varchar', length: 80 })
  name!: string;

  @Column({ name: 'sort_order', type: 'int', default: 0 })
  sortOrder!: number;

  // HH:MM, 24-hour. Optional.
  @Column({ name: 'pickup_time', type: 'varchar', length: 5, nullable: true })
  pickupTime!: string | null;
}

// A learner's place on a route for one term. A place with no release date is active. One active route per learner per term.
@Entity('transport_riders')
@Index(['schoolId', 'termId', 'learnerId'])
export class TransportRider extends TenantBase {
  @Column({ name: 'learner_id', type: 'uuid' })
  learnerId!: string;

  @Column({ name: 'route_id', type: 'uuid' })
  routeId!: string;

  @Column({ name: 'stop_id', type: 'uuid' })
  stopId!: string;

  @Column({ name: 'term_id', type: 'uuid' })
  termId!: string;

  @Column({ name: 'from_on', type: 'date' })
  fromOn!: string;

  @Column({ name: 'released_on', type: 'date', nullable: true })
  releasedOn!: string | null;

  @Column({ name: 'recorded_by_user_id', type: 'uuid', nullable: true })
  recordedByUserId!: string | null;

  @Column({ name: 'recorded_by_name', type: 'varchar', length: 80 })
  recordedByName!: string;
}
