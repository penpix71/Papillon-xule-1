import { Column, Entity, Unique } from 'typeorm';
import { TenantBase } from '../base.entity';

// Overrides only. A role with no row for a permission uses the default in DEFAULT_GRANTS.
@Entity('role_grants')
@Unique(['schoolId', 'roleCode', 'permission'])
export class RoleGrant extends TenantBase {
  @Column({ name: 'role_code', type: 'varchar', length: 20 })
  roleCode!: string;

  @Column({ type: 'varchar', length: 60 })
  permission!: string;

  @Column({ type: 'boolean' })
  granted!: boolean;
}
