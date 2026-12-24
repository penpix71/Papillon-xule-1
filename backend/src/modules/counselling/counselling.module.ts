import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Learner } from '../learners/learner.entities';
import { SchoolModule } from '../school/school.module';
import { SchoolClass } from '../school/school.entities';
import { CounsellingNote } from './counselling.entities';
import { CounsellingService } from './counselling.service';
import { CounsellingController } from './counselling.controller';

@Module({
  imports: [TypeOrmModule.forFeature([CounsellingNote, Learner, SchoolClass]), SchoolModule],
  providers: [CounsellingService],
  controllers: [CounsellingController],
  exports: [CounsellingService, TypeOrmModule],
})
export class CounsellingModule {}
