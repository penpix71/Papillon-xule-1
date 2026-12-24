import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AttendanceRecord } from '../attendance/attendance.entities';
import { Invoice, Payment } from '../fees/fee.entities';
import { Learner } from '../learners/learner.entities';
import { ReportCard } from '../results/results.entities';
import { SchoolModule } from '../school/school.module';
import { RoleAssignment, User } from '../users/user.entities';
import { ParentLink } from './portal.entities';
import { PortalService } from './portal.service';
import { PortalController } from './portal.controller';

// The parent portal. A parent sees only the learners linked to their own account; staff with learners.edit link them.
@Module({
  imports: [
    TypeOrmModule.forFeature([ParentLink, Learner, AttendanceRecord, ReportCard, Invoice, Payment, User, RoleAssignment]),
    SchoolModule,
  ],
  providers: [PortalService],
  controllers: [PortalController],
  exports: [PortalService],
})
export class PortalModule {}
