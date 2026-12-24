import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Guardian, Learner } from '../learners/learner.entities';
import { MessagingModule } from '../messaging/messaging.module';
import { SchoolModule } from '../school/school.module';
import { SickbayVisit } from './sickbay.entities';
import { SickbayService } from './sickbay.service';
import { SickbayController } from './sickbay.controller';

@Module({
  imports: [TypeOrmModule.forFeature([SickbayVisit, Learner, Guardian]), SchoolModule, MessagingModule],
  providers: [SickbayService],
  controllers: [SickbayController],
  exports: [SickbayService, TypeOrmModule],
})
export class SickbayModule {}
