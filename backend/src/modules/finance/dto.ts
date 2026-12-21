import { Type } from 'class-transformer';
import { IsIn, IsInt, IsString, Length, Min } from 'class-validator';

export const EXPENSE_CATEGORIES = ['stationery', 'utilities', 'repairs', 'transport', 'food', 'salaries', 'other'] as const;

export class CreateExpenseDto {
  @IsString() @Length(3, 200) description!: string;
  @IsIn(EXPENSE_CATEGORIES as unknown as string[]) category!: string;
  @Type(() => Number) @IsInt() @Min(1) amount!: number;
}

export class ReasonDto {
  @IsString() @Length(5, 300) reason!: string;
}

export class PayDto {
  @IsString() @Length(3, 120) reference!: string;
}
