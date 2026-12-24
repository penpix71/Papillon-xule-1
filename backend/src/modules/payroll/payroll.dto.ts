import { Type } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsIn, IsInt, IsOptional, IsString, Length, Matches, Max, Min, ValidateNested } from 'class-validator';
import { RoleCodes } from '../../common/permissions';
import { MAX_MONEY } from './payroll.calc';

// A payroll month as YYYY-MM. Only months 01 to 12 are accepted.
export const PERIOD = /^\d{4}-(0[1-9]|1[0-2])$/;

export class AllowanceDto {
  @IsString() @Length(1, 60) name!: string;
  @IsInt() @Min(0) @Max(MAX_MONEY) amount!: number;
}

// Replaces the whole salary structure. A left-out allowance list means none, and a left-out local service tax means nil.
export class SalaryDto {
  @IsInt() @Min(0) @Max(MAX_MONEY) basicPay!: number;
  @IsOptional() @IsArray() @ArrayMaxSize(12) @ValidateNested({ each: true }) @Type(() => AllowanceDto) allowances?: AllowanceDto[];
  @IsOptional() @IsInt() @Min(0) @Max(MAX_MONEY) localServiceTax?: number;
}

export class RunDto {
  @Matches(PERIOD, { message: 'The period must be a month as YYYY-MM' }) period!: string;
}

// The bank or mobile money reference for the whole run. The run cannot be marked paid without it.
export class PayDto {
  @IsString() @Length(3, 120) paidReference!: string;
}

// Share a payroll note or a run with other roles. Same meaning as the messaging share: it goes to their inbox only.
export class PayrollShareDto {
  @IsOptional() @IsString() @Length(1, 64) recordId?: string;
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(9) @IsIn(RoleCodes as unknown as string[], { each: true })
  toRoles!: string[];
  @IsString() @Length(3, 120) title!: string;
  @IsString() @Length(1, 2000) body!: string;
}
