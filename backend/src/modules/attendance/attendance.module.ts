import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Guardian, Learner } from '../learners/learner.entities';
import { MessagingModule } from '../messaging/messaging.module';
import { SchoolModule } from '../school/school.module';
import { AttendanceRecord } from './attendance.entities';
import { AttendanceService } from './attendance.service';
import { AttendanceController } from './attendance.controller';

@Module({
  imports: [TypeOrmModule.forFeature([AttendanceRecord, Learner, Guardian]), SchoolModule, MessagingModule],
  providers: [AttendanceService],
  controllers: [AttendanceController],
  exports: [AttendanceService, TypeOrmModule],
})
export class AttendanceModule {}
