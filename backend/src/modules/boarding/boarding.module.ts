import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Guardian, Learner } from '../learners/learner.entities';
import { MessagingModule } from '../messaging/messaging.module';
import { SchoolModule } from '../school/school.module';
import { Term } from '../school/school.entities';
import { BoardingPlace, BoardingRollEntry, Dormitory, Exeat } from './boarding.entities';
import { BoardingService } from './boarding.service';
import { BoardingController } from './boarding.controller';

@Module({
  imports: [
    TypeOrmModule.forFeature([Dormitory, BoardingPlace, BoardingRollEntry, Exeat, Learner, Guardian, Term]),
    SchoolModule,
    MessagingModule,
  ],
  providers: [BoardingService],
  controllers: [BoardingController],
  exports: [BoardingService, TypeOrmModule],
})
export class BoardingModule {}
