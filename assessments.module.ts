import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Learner } from '../learners/learner.entities';
import { SchoolModule } from '../school/school.module';
import { Assessment, Mark } from './assessment.entities';
import { AssessmentsService } from './assessments.service';
import { AssessmentsController } from './assessments.controller';

@Module({
  imports: [TypeOrmModule.forFeature([Assessment, Mark, Learner]), SchoolModule],
  providers: [AssessmentsService],
  controllers: [AssessmentsController],
  exports: [AssessmentsService, TypeOrmModule],
})
export class AssessmentsModule {}
