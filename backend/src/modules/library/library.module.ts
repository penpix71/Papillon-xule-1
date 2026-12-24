import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Guardian, Learner } from '../learners/learner.entities';
import { MessagingModule } from '../messaging/messaging.module';
import { SchoolModule } from '../school/school.module';
import { User } from '../users/user.entities';
import { LibraryBook, LibraryLoan } from './library.entities';
import { LibraryService } from './library.service';
import { LibraryController } from './library.controller';

@Module({
  imports: [TypeOrmModule.forFeature([LibraryBook, LibraryLoan, Learner, Guardian, User]), SchoolModule, MessagingModule],
  providers: [LibraryService],
  controllers: [LibraryController],
  exports: [LibraryService],
})
export class LibraryModule {}
