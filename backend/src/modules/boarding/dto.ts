import { Type } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsIn, IsInt, IsOptional, IsString, IsUUID, Length, Matches, Max, Min, ValidateNested } from 'class-validator';
import { RoleCodes } from '../../common/permissions';
import { ROLL_STATUSES, RollStatus } from './boarding.entities';

export const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export class DormitoryDto {
  @IsString() @Length(2, 60) name!: string;
  @IsIn(['boys', 'girls']) sex!: 'boys' | 'girls';
  @IsInt() @Min(1) @Max(500) capacity!: number;
}

export class UpdateDormitoryDto {
  @IsOptional() @IsString() @Length(2, 60) name?: string;
  @IsOptional() @IsIn(['boys', 'girls']) sex?: 'boys' | 'girls';
  @IsOptional() @IsInt() @Min(1) @Max(500) capacity?: number;
}

export class AllocateDto {
  @IsUUID() learnerId!: string;
  @IsUUID() dormitoryId!: string;
  @IsUUID() termId!: string;
  @Matches(DATE_RE) allocatedOn!: string;
}

export class ReleaseDto {
  @Matches(DATE_RE) releasedOn!: string;
}

export class RollEntryDto {
  @IsUUID() learnerId!: string;
  @IsIn(ROLL_STATUSES as unknown as string[]) status!: RollStatus;
  @IsOptional() @IsString() @Length(0, 200) note?: string;
}

export class SaveRollDto {
  @Matches(DATE_RE) date!: string;
  @IsOptional() @IsUUID() termId?: string;
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(1000) @ValidateNested({ each: true }) @Type(() => RollEntryDto)
  entries!: RollEntryDto[];
}

export class ExeatDto {
  @IsUUID() learnerId!: string;
  @IsIn(['exeat', 'leave_out']) kind!: 'exeat' | 'leave_out';
  @Matches(DATE_RE) fromOn!: string;
  @Matches(DATE_RE) toOn!: string;
  @IsString() @Length(3, 300) reason!: string;
}

export class BoardingShareDto {
  @Matches(DATE_RE) date!: string;
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(9) @IsIn(RoleCodes as unknown as string[], { each: true })
  toRoles!: string[];
  @IsString() @Length(3, 120) title!: string;
}
