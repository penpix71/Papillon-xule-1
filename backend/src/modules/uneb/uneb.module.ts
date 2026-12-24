import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Learner } from '../learners/learner.entities';
import { SchoolModule } from '../school/school.module';
import { AcademicYear, LearningArea, SchoolClass } from '../school/school.entities';
import { UnebBatch, UnebCandidate, UnebEntry } from './uneb.entities';
import { UnebService } from './uneb.service';
import { UnebController } from './uneb.controller';

@Module({
  imports: [TypeOrmModule.forFeature([UnebBatch, UnebCandidate, UnebEntry, Learner, LearningArea, AcademicYear, SchoolClass]), SchoolModule],
  providers: [UnebService],
  controllers: [UnebController],
  exports: [UnebService, TypeOrmModule],
})
export class UnebModule {}
