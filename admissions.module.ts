import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { LearnersModule } from '../learners/learners.module';
import { Application } from './application.entity';
import { AdmissionsService } from './admissions.service';
import { AdmissionsController } from './admissions.controller';

@Module({
  imports: [TypeOrmModule.forFeature([Application]), LearnersModule],
  providers: [AdmissionsService],
  controllers: [AdmissionsController],
  exports: [AdmissionsService, TypeOrmModule],
})
export class AdmissionsModule {}
