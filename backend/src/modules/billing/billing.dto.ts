import { IsIn, IsInt, IsOptional, IsString, Length, Matches, Max, Min, ValidateIf } from 'class-validator';

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

export class SubscriptionTermsDto {
  @IsInt() @Min(1) @Max(100_000_000) planAmount!: number;
  @IsIn([1, 3, 12]) cycleMonths!: number;
  @Matches(ISO_DATE, { message: 'Enter the start date as YYYY-MM-DD.' }) startsOn!: string;
}

export class SubscriptionPaymentDto {
  @IsInt() @Min(1) @Max(100_000_000) amount!: number;
  @IsIn(['cash', 'bank_slip', 'mtn_momo', 'airtel_money']) method!: string;
  @IsOptional() @IsString() @Length(1, 80) reference?: string;
  @IsOptional() @Matches(ISO_DATE, { message: 'Enter the payment date as YYYY-MM-DD.' }) paidOn?: string;
  @IsOptional() @IsString() @Length(1, 200) note?: string;
}

export class GraceDto {
  // A date extends the allowance until that day. Null clears the extension.
  @ValidateIf((o: GraceDto) => o.until !== null)
  @Matches(ISO_DATE, { message: 'Enter the date as YYYY-MM-DD, or null to clear it.' })
  until!: string | null;
}
