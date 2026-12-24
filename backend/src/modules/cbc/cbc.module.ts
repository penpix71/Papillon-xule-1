import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Learner } from '../learners/learner.entities';
import { LearningArea, School, SchoolClass, Term } from '../school/school.entities';
import { User } from '../users/user.entities';
import { MessagingModule } from '../messaging/messaging.module';
import { CbcComment, CbcRating, CbcScale, CbcStrand, CbcSubStrand } from './cbc.entities';
import { CbcService } from './cbc.service';
import { CbcController } from './cbc.controller';

// CBC for Nursery to P7. This module owns the strands, the scale, ratings and term comments.
// Learners, classes, terms and subjects come from the school modules and are read only here.
@Module({
  imports: [
    TypeOrmModule.forFeature([CbcStrand, CbcSubStrand, CbcScale, CbcRating, CbcComment, Learner, Term, SchoolClass, LearningArea, User, School]),
    MessagingModule,
  ],
  providers: [CbcService],
  controllers: [CbcController],
  exports: [CbcService],
})
export class CbcModule {}
