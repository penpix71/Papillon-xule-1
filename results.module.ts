import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Assessment, Mark } from '../assessments/assessment.entities';
import { Learner } from '../learners/learner.entities';
import { SchoolModule } from '../school/school.module';
import { ReportCard } from './results.entities';
import { ResultsService } from './results.service';
import { ResultsController } from './results.controller';

@Module({
  imports: [TypeOrmModule.forFeature([ReportCard, Assessment, Mark, Learner]), SchoolModule],
  providers: [ResultsService],
  controllers: [ResultsController],
  exports: [ResultsService, TypeOrmModule],
})
export class ResultsModule {}
