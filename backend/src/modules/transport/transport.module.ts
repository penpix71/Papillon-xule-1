import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Guardian, Learner } from '../learners/learner.entities';
import { MessagingModule } from '../messaging/messaging.module';
import { SchoolModule } from '../school/school.module';
import { Term } from '../school/school.entities';
import { TransportRider, TransportRoute, TransportStop } from './transport.entities';
import { TransportService } from './transport.service';
import { TransportController } from './transport.controller';

@Module({
  imports: [TypeOrmModule.forFeature([TransportRoute, TransportStop, TransportRider, Learner, Guardian, Term]), SchoolModule, MessagingModule],
  providers: [TransportService],
  controllers: [TransportController],
  exports: [TransportService, TypeOrmModule],
})
export class TransportModule {}
