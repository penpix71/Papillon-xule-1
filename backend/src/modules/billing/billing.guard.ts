import { CanActivate, ExecutionContext, HttpException, HttpStatus, Injectable } from '@nestjs/common';
import { BillingService } from './billing.service';

export const PRINT_PAUSED = 'Printing and exports are paused until the school’s subscription balance is cleared.';

// Printing and exports stop while the school is frozen. The API answers 402 Payment Required.
// Entering marks, posting fees and recording payments carry on.
@Injectable()
export class PrintFreezeGuard implements CanActivate {
  constructor(private readonly billing: BillingService) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const req = ctx.switchToHttp().getRequest();
    if (req.user && (await this.billing.isFrozen(req.user.schoolId))) {
      throw new HttpException({ statusCode: HttpStatus.PAYMENT_REQUIRED, message: PRINT_PAUSED }, HttpStatus.PAYMENT_REQUIRED);
    }
    return true;
  }
}
