import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { StaffMember } from '../hr/hr.entities';
import { MessagingModule } from '../messaging/messaging.module';
import { SchoolModule } from '../school/school.module';
import { PayrollLine, PayrollRun, SalaryStructure } from './payroll.entities';
import { PayrollService } from './payroll.service';
import { PayrollController } from './payroll.controller';

@Module({
  imports: [TypeOrmModule.forFeature([SalaryStructure, PayrollRun, PayrollLine, StaffMember]), SchoolModule, MessagingModule],
  providers: [PayrollService],
  controllers: [PayrollController],
  exports: [PayrollService, TypeOrmModule],
})
export class PayrollModule {}
