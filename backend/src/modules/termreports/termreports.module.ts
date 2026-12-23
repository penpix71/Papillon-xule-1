import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Learner } from '../learners/learner.entities';
import { Invoice } from '../fees/fee.entities';
import { AcademicYear, LearningArea, School, SchoolClass, Term } from '../school/school.entities';
import { SchoolModule } from '../school/school.module';
import { RoleAssignment, User } from '../users/user.entities';
import { MarkDelegation, ReportComment, ReportMark, ReportStage, SubjectAssignment } from './termreports.entities';
import { TermReportsController } from './termreports.controller';
import { TermReportsService } from './termreports.service';

// Term reports (MOT and EOT) beside the existing report cards. Its own tables; it only reads the other modules.
@Module({
  imports: [
    TypeOrmModule.forFeature([
      SubjectAssignment,
      ReportMark,
      MarkDelegation,
      ReportStage,
      ReportComment,
      SchoolClass,
      LearningArea,
      Term,
      AcademicYear,
      School,
      Learner,
      Invoice,
      User,
      RoleAssignment,
    ]),
    SchoolModule,
  ],
  providers: [TermReportsService],
  controllers: [TermReportsController],
})
export class TermReportsModule {}
