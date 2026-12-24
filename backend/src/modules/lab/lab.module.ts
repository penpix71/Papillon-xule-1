import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { MessagingModule } from '../messaging/messaging.module';
import { SchoolModule } from '../school/school.module';
import { LabItem, LabMovement, LabPractical } from './lab.entities';
import { LabService } from './lab.service';
import { LabController } from './lab.controller';

@Module({
  imports: [TypeOrmModule.forFeature([LabItem, LabPractical, LabMovement]), SchoolModule, MessagingModule],
  providers: [LabService],
  controllers: [LabController],
  exports: [LabService],
})
export class LabModule {}
