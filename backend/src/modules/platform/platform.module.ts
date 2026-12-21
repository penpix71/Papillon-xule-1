import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { School } from '../school/school.entities';
import { RoleAssignment, User } from '../users/user.entities';
import { PlatformAdmin, SupportNote } from './platform.entities';
import { PlatformBootstrap } from './platform.bootstrap';
import { PlatformController } from './platform.controller';
import { PlatformService } from './platform.service';

@Module({
  imports: [TypeOrmModule.forFeature([PlatformAdmin, School, User, RoleAssignment, SupportNote])],
  providers: [PlatformService, PlatformBootstrap],
  controllers: [PlatformController],
})
export class PlatformModule {}
