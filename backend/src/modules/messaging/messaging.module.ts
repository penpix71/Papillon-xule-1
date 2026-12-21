import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Guardian, Learner } from '../learners/learner.entities';
import { SchoolModule } from '../school/school.module';
import { Message, Share } from './message.entities';
import { MessagingService } from './messaging.service';
import { MessagingController } from './messaging.controller';

@Module({
  imports: [TypeOrmModule.forFeature([Message, Share, Learner, Guardian]), SchoolModule],
  providers: [MessagingService],
  controllers: [MessagingController],
  exports: [MessagingService, TypeOrmModule],
})
export class MessagingModule {}
