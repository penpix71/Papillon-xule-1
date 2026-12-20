import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Learner } from '../learners/learner.entities';
import { SchoolModule } from '../school/school.module';
import { FeeStructure, Invoice, Payment } from './fee.entities';
import { FeesService } from './fees.service';
import { FeesController } from './fees.controller';

@Module({
  imports: [TypeOrmModule.forFeature([FeeStructure, Invoice, Payment, Learner]), SchoolModule],
  providers: [FeesService],
  controllers: [FeesController],
  exports: [FeesService, TypeOrmModule],
})
export class FeesModule {}
