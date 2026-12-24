import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { RoleAssignment, User } from '../users/user.entities';
import { LearningArea, School, SchoolClass, Term } from '../school/school.entities';
import { MessagingModule } from '../messaging/messaging.module';
import { TermPeriod, TimetableSlot } from './timetable.entities';
import { TimetableService } from './timetable.service';
import { TimetableController } from './timetable.controller';

// Reads the school's terms, classes and subjects, and the users who teach. It owns only the periods and slots.
@Module({
  imports: [
    TypeOrmModule.forFeature([TermPeriod, TimetableSlot, Term, SchoolClass, LearningArea, School, User, RoleAssignment]),
    MessagingModule,
  ],
  providers: [TimetableService],
  controllers: [TimetableController],
  exports: [TimetableService],
})
export class TimetableModule {}
