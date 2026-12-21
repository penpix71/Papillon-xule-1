import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AcademicYear, LearningArea, School, SchoolClass, SchoolCounter, Term } from './school.entities';
import { SchoolService } from './school.service';
import { SchoolController } from './school.controller';

@Module({
  imports: [TypeOrmModule.forFeature([School, AcademicYear, Term, SchoolClass, LearningArea, SchoolCounter])],
  providers: [SchoolService],
  controllers: [SchoolController],
  exports: [SchoolService, TypeOrmModule],
})
export class SchoolModule {}
