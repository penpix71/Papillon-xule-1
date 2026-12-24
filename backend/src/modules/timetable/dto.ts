import { ArrayMaxSize, ArrayMinSize, IsArray, IsIn, IsInt, IsOptional, IsString, IsUUID, Length, Matches, Max, Min } from 'class-validator';
import { RoleCodes } from '../../common/permissions';

// 24-hour clock, HH:MM.
export const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

export class TermQueryDto {
  @IsUUID() termId!: string;
}

export class CreatePeriodDto {
  @IsUUID() termId!: string;
  @IsInt() @Min(1) @Max(6) weekday!: number;
  @IsString() @Length(1, 30) name!: string;
  @Matches(TIME_RE, { message: 'Start time must be HH:MM, 24-hour clock' }) startTime!: string;
  @Matches(TIME_RE, { message: 'End time must be HH:MM, 24-hour clock' }) endTime!: string;
}

// The weekday of a period cannot change. Slots are placed on it.
export class UpdatePeriodDto {
  @IsOptional() @IsString() @Length(1, 30) name?: string;
  @IsOptional() @Matches(TIME_RE, { message: 'Start time must be HH:MM, 24-hour clock' }) startTime?: string;
  @IsOptional() @Matches(TIME_RE, { message: 'End time must be HH:MM, 24-hour clock' }) endTime?: string;
}

export class SlotQueryDto {
  @IsUUID() termId!: string;
  @IsOptional() @IsUUID() classId?: string;
  @IsOptional() @IsUUID() teacherId?: string;
}

export class GridQueryDto {
  @IsUUID() termId!: string;
  // Exactly one of classId or teacherId is needed. The service checks this.
  @IsOptional() @IsUUID() classId?: string;
  @IsOptional() @IsUUID() teacherId?: string;
}

export class CreateSlotDto {
  @IsUUID() termId!: string;
  @IsUUID() classId!: string;
  @IsUUID() learningAreaId!: string;
  @IsOptional() @IsUUID() teacherId?: string | null;
  @IsOptional() @IsString() @Length(0, 30) room?: string | null;
  @IsInt() @Min(1) @Max(6) weekday!: number;
  @IsUUID() periodId!: string;
}

export class UpdateSlotDto {
  @IsOptional() @IsUUID() classId?: string;
  @IsOptional() @IsUUID() learningAreaId?: string;
  @IsOptional() @IsUUID() teacherId?: string | null;
  @IsOptional() @IsString() @Length(0, 30) room?: string | null;
  @IsOptional() @IsInt() @Min(1) @Max(6) weekday?: number;
  @IsOptional() @IsUUID() periodId?: string;
}

export class ShareTimetableDto {
  @IsUUID() termId!: string;
  @IsOptional() @IsUUID() classId?: string;
  @IsOptional() @IsUUID() teacherId?: string;
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(9) @IsIn(RoleCodes as unknown as string[], { each: true })
  toRoles!: string[];
  @IsString() @Length(3, 120) title!: string;
}
