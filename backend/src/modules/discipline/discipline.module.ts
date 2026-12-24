import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Guardian, Learner } from '../learners/learner.entities';
import { MessagingModule } from '../messaging/messaging.module';
import { SchoolModule } from '../school/school.module';
import { SchoolClass } from '../school/school.entities';
import { DisciplineAction, DisciplineIncident } from './discipline.entities';
import { DisciplineService } from './discipline.service';
import { DisciplineController } from './discipline.controller';

@Module({
  imports: [TypeOrmModule.forFeature([DisciplineIncident, DisciplineAction, Learner, Guardian, SchoolClass]), SchoolModule, MessagingModule],
  providers: [DisciplineService],
  controllers: [DisciplineController],
  exports: [DisciplineService, TypeOrmModule],
})
export class DisciplineModule {}
