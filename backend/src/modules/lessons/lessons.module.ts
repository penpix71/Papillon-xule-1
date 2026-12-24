import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { LearningArea, School, SchoolClass, Term } from '../school/school.entities';
import { User } from '../users/user.entities';
import { MessagingModule } from '../messaging/messaging.module';
import { LessonPlan } from './lessons.entities';
import { LessonsService } from './lessons.service';
import { LessonsController } from './lessons.controller';

// Lesson plans. The plan table is owned here; terms, classes, subjects and users are read only.
@Module({
  imports: [TypeOrmModule.forFeature([LessonPlan, Term, SchoolClass, LearningArea, School, User]), MessagingModule],
  providers: [LessonsService],
  controllers: [LessonsController],
  exports: [LessonsService],
})
export class LessonsModule {}
