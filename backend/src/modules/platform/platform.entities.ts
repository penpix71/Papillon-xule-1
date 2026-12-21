import { Column, CreateDateColumn, Entity, PrimaryGeneratedColumn } from 'typeorm';
import { TenantBase } from '../../common/base.entity';

// The application admin. Sits above every school. A school account cannot sign in here, and this account cannot sign in to a school.
@Entity('platform_admins')
export class PlatformAdmin {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ type: 'varchar', unique: true })
  email!: string;

  @Column({ type: 'varchar' })
  name!: string;

  @Column({ name: 'password_hash', type: 'varchar' })
  passwordHash!: string;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;
}

// A note the application owner keeps about a school, for example "called the head on 3 Jan about the fee".
@Entity('support_notes')
export class SupportNote extends TenantBase {
  @Column({ type: 'text' })
  body!: string;

  @Column({ name: 'author_name', type: 'varchar', length: 80 })
  authorName!: string;
}
