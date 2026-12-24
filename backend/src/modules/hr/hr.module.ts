import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { MessagingModule } from '../messaging/messaging.module';
import { SchoolModule } from '../school/school.module';
import { User } from '../users/user.entities';
import { LeaveRequest, StaffMember } from './hr.entities';
import { HrService } from './hr.service';
import { HrController } from './hr.controller';

@Module({
  imports: [TypeOrmModule.forFeature([StaffMember, LeaveRequest, User]), SchoolModule, MessagingModule],
  providers: [HrService],
  controllers: [HrController],
  exports: [HrService, TypeOrmModule],
})
export class HrModule {}
