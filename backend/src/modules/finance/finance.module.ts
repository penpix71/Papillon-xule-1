import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Expense } from './expense.entities';
import { FinanceService } from './finance.service';
import { FinanceController } from './finance.controller';

@Module({
  imports: [TypeOrmModule.forFeature([Expense])],
  providers: [FinanceService],
  controllers: [FinanceController],
  exports: [FinanceService, TypeOrmModule],
})
export class FinanceModule {}
