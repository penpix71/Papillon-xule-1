import { Type } from 'class-transformer';
import {
  ArrayMinSize,
  IsArray,
  IsDateString,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Length,
  Min,
  ValidateNested,
} from 'class-validator';
import { CLASS_LEVELS } from '../school/dto';

export class FeeItemDto {
  @IsString() @Length(2, 60) name!: string;
  @IsInt() @Min(0) amount!: number;
}

export class UpsertStructureDto {
  @IsUUID() termId!: string;
  @IsIn(CLASS_LEVELS as unknown as string[]) level!: string;
  @IsOptional() boarding?: boolean;
  @IsArray() @ArrayMinSize(1) @ValidateNested({ each: true }) @Type(() => FeeItemDto) items!: FeeItemDto[];
}

export class GenerateInvoicesDto {
  @IsUUID() termId!: string;
  @IsUUID() classId!: string;
  @IsOptional() @IsDateString() dueOn?: string;
}

export const METHODS = ['cash', 'bank_slip', 'mtn_momo', 'airtel_money'] as const;

export class RecordPaymentDto {
  @IsUUID() invoiceId!: string;
  @Type(() => Number) @IsInt() @Min(1) amount!: number;
  @IsIn(METHODS as unknown as string[]) method!: string;
  @IsOptional() @IsString() @Length(3, 120) reference?: string;
  @IsOptional() @IsString() @Length(2, 80) payerName?: string;
  @IsOptional() @IsString() @Length(0, 300) note?: string;
}

export class MobileMoneyCallbackDto {
  @IsUUID() schoolId!: string;
  // The admission number the parent typed as the payment account.
  @IsString() @Length(3, 30) account!: string;
  @Type(() => Number) @IsInt() @Min(1) amount!: number;
  @IsString() @Length(3, 120) transactionId!: string;
  @IsIn(['SUCCESS', 'FAILED', 'PENDING']) status!: string;
}
