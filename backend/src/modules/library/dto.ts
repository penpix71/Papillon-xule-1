import { Type } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsDateString, IsIn, IsInt, IsOptional, IsString, IsUUID, Length, Matches, Max, Min } from 'class-validator';
import { RoleCodes } from '../../common/permissions';

// ISBN-10 or ISBN-13 with or without hyphens. The check digit is not verified, so a typo is kept as typed.
const ISBN = /^[0-9Xx-]{10,17}$/;

export class CreateBookDto {
  @IsString() @Length(2, 160) title!: string;
  @IsString() @Length(2, 120) author!: string;
  @IsOptional() @IsString() @Matches(ISBN, { message: 'ISBN must be 10 or 13 digits' }) isbn?: string;
  @Type(() => Number) @IsInt() @Min(1) @Max(9999) copies!: number;
  @IsString() @Length(1, 40) shelf!: string;
}

export class UpdateBookDto {
  @IsOptional() @IsString() @Length(2, 160) title?: string;
  @IsOptional() @IsString() @Length(2, 120) author?: string;
  @IsOptional() @IsString() @Matches(ISBN, { message: 'ISBN must be 10 or 13 digits' }) isbn?: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(9999) copies?: number;
  @IsOptional() @IsString() @Length(1, 40) shelf?: string;
}

export class IssueDto {
  @IsUUID() bookId!: string;
  // Exactly one of these is sent: a learner, or a staff user.
  @IsOptional() @IsUUID() learnerId?: string;
  @IsOptional() @IsUUID() userId?: string;
  @IsOptional() @IsDateString() issuedOn?: string;
  @IsDateString() dueOn!: string;
}

export class ReturnDto {
  @IsOptional() @IsDateString() returnedOn?: string;
}

export class OverdueMessageDto {
  // Leave empty to remind about every overdue loan.
  @IsOptional() @IsArray() @ArrayMaxSize(500) @IsUUID('all', { each: true }) loanIds?: string[];
}

export const LOAN_STATUSES = ['open', 'returned', 'all'] as const;
export type LoanStatus = (typeof LOAN_STATUSES)[number];

// Share a book's details with other roles. The note goes to their inbox (messaging share); the body is built on the server.
export class ShareRecordDto {
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(9) @IsIn(RoleCodes as unknown as string[], { each: true })
  toRoles!: string[];
  @IsString() @Length(3, 120) title!: string;
}
