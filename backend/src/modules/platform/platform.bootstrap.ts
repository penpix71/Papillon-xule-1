import { Injectable, Logger, OnApplicationBootstrap } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import * as bcrypt from 'bcryptjs';
import { Repository } from 'typeorm';
import { config } from '../../config';
import { PlatformAdmin } from './platform.entities';

// Creates or updates the application admin from the environment on every start. Safe to run each time.
@Injectable()
export class PlatformBootstrap implements OnApplicationBootstrap {
  private readonly log = new Logger('Platform');

  constructor(@InjectRepository(PlatformAdmin) private readonly admins: Repository<PlatformAdmin>) {}

  async onApplicationBootstrap(): Promise<void> {
    const email = config.platformAdmin.email.trim().toLowerCase();
    const password = config.platformAdmin.password;
    if (!email || !password) {
      this.log.warn('No application admin is set. Set PLATFORM_ADMIN_EMAIL and PLATFORM_ADMIN_PASSWORD, then restart.');
      return;
    }
    if (password.length < 12) {
      this.log.error('PLATFORM_ADMIN_PASSWORD must be at least 12 characters. The application admin was not set up.');
      return;
    }

    const existing = await this.admins.findOne({ where: { email } });
    if (existing && (await bcrypt.compare(password, existing.passwordHash))) return;

    const passwordHash = await bcrypt.hash(password, 10);
    if (existing) {
      existing.passwordHash = passwordHash;
      await this.admins.save(existing);
      this.log.log(`Application admin password updated for ${email}`);
    } else {
      await this.admins.save(this.admins.create({ email, name: 'Application admin', passwordHash }));
      this.log.log(`Application admin created for ${email}`);
    }
  }
}
