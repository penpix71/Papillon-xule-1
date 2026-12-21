import { IsEmail, IsIn, IsInt, IsOptional, IsString, Length, Matches, Max, Min } from 'class-validator';

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

export class PlatformLoginDto {
  @IsEmail() email!: string;
  @IsString() @Length(1, 200) password!: string;
}

export class CreateSchoolDto {
  @IsString() @Length(3, 120) schoolName!: string;
  @IsOptional() @IsString() @Length(1, 40) emisNumber?: string;
  @IsOptional() @IsString() @Length(1, 200) address?: string;
  @IsOptional() @IsString() @Length(9, 20) schoolPhone?: string;
  @IsString() @Length(3, 80) adminName!: string;
  @IsEmail() adminEmail!: string;
  @IsOptional() @IsString() @Length(9, 20) adminPhone?: string;

  // The subscription the school pays the application owner: UGX per cycle, the cycle length, and the first cycle's start.
  @IsInt() @Min(1) @Max(100_000_000) planAmount!: number;
  @IsIn([1, 3, 12]) cycleMonths!: number;
  @Matches(ISO_DATE, { message: 'Enter the billing start date as YYYY-MM-DD.' }) startsOn!: string;
}

// Corrections to a school's details. A field left out stays as it is. A field sent as null is cleared.
export class UpdateSchoolDto {
  @IsOptional() @IsString() @Length(3, 120) schoolName?: string;
  @IsOptional() @IsString() @Length(1, 40) emisNumber?: string | null;
  @IsOptional() @IsString() @Length(1, 200) address?: string | null;
  @IsOptional() @IsString() @Length(9, 20) schoolPhone?: string | null;
}

export class SupportNoteDto {
  @IsString() @Length(1, 1000) body!: string;
}
