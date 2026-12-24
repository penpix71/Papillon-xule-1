import { Transform } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsIn, IsOptional, IsString, IsUUID, Length, Matches, ValidateIf } from 'class-validator';
import { RoleCodes } from '../../common/permissions';
import { EMPLOYMENT_TYPES, LEAVE_TYPES } from './hr.entities';

// Dates are sent as YYYY-MM-DD. The service also checks that the date exists (no 30 February).
export const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

// Trims text. A blank text box becomes null, so an empty form field clears an optional value
// and is refused for a required one.
const cleanText = Transform(({ value }) => {
  if (typeof value !== 'string') return value;
  const t = value.trim();
  return t === '' ? null : t;
});

// Only checks a field that was sent. A field that is left out is not changed, and null is then refused by the rules below.
const sent = ValidateIf((_o, value) => value !== undefined);

// A staff number is typed by the school (letters, digits, slash, dot, dash or space). Blank on create means "make one".
const STAFF_NO = /^[A-Za-z0-9][A-Za-z0-9/.\- ]{0,23}$/;

export class CreateStaffDto {
  @IsOptional() @cleanText @Matches(STAFF_NO) staffNo?: string | null;
  // Optional link to a login account of this school. The service checks that the account belongs to this school.
  @IsOptional() @IsUUID() userId?: string | null;
  @cleanText @IsString() @Length(3, 120) fullName!: string;
  @cleanText @IsString() @Length(2, 80) department!: string;
  @cleanText @IsString() @Length(2, 80) post!: string;
  @IsIn(EMPLOYMENT_TYPES as unknown as string[]) employmentType!: string;
  @Matches(ISO_DATE) startDate!: string;
  @IsOptional() @cleanText @Matches(ISO_DATE) endDate?: string | null;
  @IsOptional() @cleanText @IsString() @Length(1, 20) nssfNo?: string | null;
  @IsOptional() @cleanText @IsString() @Length(1, 20) tin?: string | null;
}

// Every field is optional. Null clears a nullable field (end date, login link, NSSF, TIN).
// A required field sent as null or blank is refused.
export class UpdateStaffDto {
  @sent @cleanText @Matches(STAFF_NO) staffNo?: string;
  @IsOptional() @IsUUID() userId?: string | null;
  @sent @cleanText @IsString() @Length(3, 120) fullName?: string;
  @sent @cleanText @IsString() @Length(2, 80) department?: string;
  @sent @cleanText @IsString() @Length(2, 80) post?: string;
  @sent @IsIn(EMPLOYMENT_TYPES as unknown as string[]) employmentType?: string;
  @sent @Matches(ISO_DATE) startDate?: string;
  @IsOptional() @cleanText @Matches(ISO_DATE) endDate?: string | null;
  @IsOptional() @cleanText @IsString() @Length(1, 20) nssfNo?: string | null;
  @IsOptional() @cleanText @IsString() @Length(1, 20) tin?: string | null;
}

// A leave request. There is no reason field on purpose: medical reasons must not be stored.
export class LeaveDto {
  @IsUUID() staffId!: string;
  @IsIn(LEAVE_TYPES as unknown as string[]) type!: string;
  @Matches(ISO_DATE) startDate!: string;
  @Matches(ISO_DATE) endDate!: string;
}

// Share a note with other roles. Same meaning as the messaging share: the recipients see the note in their inbox.
export class HrShareDto {
  @IsOptional() @IsUUID() recordId?: string;
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(9) @IsIn(RoleCodes as unknown as string[], { each: true })
  toRoles!: string[];
  @IsString() @Length(3, 120) title!: string;
  @IsString() @Length(1, 2000) body!: string;
}
