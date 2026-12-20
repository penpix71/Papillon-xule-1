import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { SchoolModule } from '../school/school.module';
import { Guardian, Learner, LearnerMedical, ParentConsent } from './learner.entities';
import { LearnersService } from './learners.service';
import { LearnersController } from './learners.controller';

@Module({
  imports: [TypeOrmModule.forFeature([Learner, Guardian, LearnerMedical, ParentConsent]), SchoolModule],
  providers: [LearnersService],
  controllers: [LearnersController],
  exports: [LearnersService, TypeOrmModule],
})
export class LearnersModule {}
