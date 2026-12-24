import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Guardian, Learner } from '../learners/learner.entities';
import { MessagingModule } from '../messaging/messaging.module';
import { SchoolModule } from '../school/school.module';
import { SportsFixture, SportsMember, SportsTeam } from './sports.entities';
import { SportsService } from './sports.service';
import { SportsController } from './sports.controller';

@Module({
  imports: [TypeOrmModule.forFeature([SportsTeam, SportsMember, SportsFixture, Learner, Guardian]), SchoolModule, MessagingModule],
  providers: [SportsService],
  controllers: [SportsController],
  exports: [SportsService],
})
export class SportsModule {}
