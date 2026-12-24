import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AttendanceRecord } from '../attendance/attendance.entities';
import { Invoice } from '../fees/fee.entities';
import { Learner } from '../learners/learner.entities';
import { MessagingModule } from '../messaging/messaging.module';
import { ReportCard } from '../results/results.entities';
import { SchoolModule } from '../school/school.module';
import { AnalyticsService } from './analytics.service';
import { AnalyticsController } from './analytics.controller';
import { BogService } from './bog.service';
import { BogController } from './bog.controller';

// Read-only figures from the other modules. Writes go only to the audit log and the messaging inbox.
@Module({
  imports: [TypeOrmModule.forFeature([Learner, AttendanceRecord, ReportCard, Invoice]), SchoolModule, MessagingModule],
  providers: [AnalyticsService, BogService],
  controllers: [AnalyticsController, BogController],
  exports: [AnalyticsService],
})
export class AnalyticsModule {}
