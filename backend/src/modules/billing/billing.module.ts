import { Global, Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { School } from '../school/school.entities';
import { SchoolSubscription, SubscriptionInvoice, SubscriptionPayment } from './billing.entities';
import { BillingController } from './billing.controller';
import { BillingService } from './billing.service';
import { PrintFreezeGuard } from './billing.guard';

// Global, so the fees, results and learners modules can check the freeze without importing this one.
@Global()
@Module({
  imports: [TypeOrmModule.forFeature([SchoolSubscription, SubscriptionInvoice, SubscriptionPayment, School])],
  providers: [BillingService, PrintFreezeGuard],
  controllers: [BillingController],
  exports: [BillingService, PrintFreezeGuard],
})
export class BillingModule {}
