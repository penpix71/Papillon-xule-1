import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { MessagingModule } from '../messaging/messaging.module';
import { SchoolModule } from '../school/school.module';
import { FeedingMenu, FeedingServing } from './feeding.entities';
import { FeedingService } from './feeding.service';
import { FeedingController } from './feeding.controller';

@Module({
  imports: [TypeOrmModule.forFeature([FeedingMenu, FeedingServing]), SchoolModule, MessagingModule],
  providers: [FeedingService],
  controllers: [FeedingController],
  exports: [FeedingService, TypeOrmModule],
})
export class FeedingModule {}
