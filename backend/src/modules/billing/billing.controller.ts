import { Controller, Get } from '@nestjs/common';
import { Actor, AllowWhileMustChange, CurrentActor } from '../../common/decorators';
import { BillingService } from './billing.service';

@Controller('billing')
export class BillingController {
  constructor(private readonly billing: BillingService) {}

  // Any signed-in person can see whether the school is in good standing. The amount is shown only to people who can see fees.
  @AllowWhileMustChange()
  @Get('status')
  status(@CurrentActor() actor: Actor) {
    return this.billing.schoolView(actor);
  }
}
