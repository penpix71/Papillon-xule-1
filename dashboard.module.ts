import { Module } from '@nestjs/common';
import { SchoolModule } from '../school/school.module';
import { DashboardService } from './dashboard.service';
import { DashboardController } from './dashboard.controller';

@Module({
  imports: [SchoolModule],
  providers: [DashboardService],
  controllers: [DashboardController],
})
export class DashboardModule {}
