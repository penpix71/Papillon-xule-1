import { Type } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsDateString, IsIn, IsInt, IsOptional, IsString, IsUUID, Length, Max, Min } from 'class-validator';
import { RoleCodes } from '../../common/permissions';

export class CreatePlanDto {
  @IsUUID() termId!: string;
  @IsUUID() classId!: string;
  @IsUUID() learningAreaId!: string;
  @IsInt() @Min(1) @Max(14) week!: number;
  @IsDateString() date!: string;
  @IsString() @Length(3, 200) topic!: string;
  @IsOptional() @IsString() @Length(0, 4000) objectives?: string | null;
  @IsOptional() @IsString() @Length(0, 4000) activities?: string | null;
  @IsOptional() @IsString() @Length(0, 4000) resources?: string | null;
}

// Every field is optional. Only the author can change a draft.
export class UpdatePlanDto {
  @IsOptional() @IsUUID() classId?: string;
  @IsOptional() @IsUUID() learningAreaId?: string;
  @IsOptional() @IsInt() @Min(1) @Max(14) week?: number;
  @IsOptional() @IsDateString() date?: string;
  @IsOptional() @IsString() @Length(3, 200) topic?: string;
  @IsOptional() @IsString() @Length(0, 4000) objectives?: string | null;
  @IsOptional() @IsString() @Length(0, 4000) activities?: string | null;
  @IsOptional() @IsString() @Length(0, 4000) resources?: string | null;
}

export class ReturnPlanDto {
  @IsString() @Length(3, 500) reason!: string;
}

export class SharePlanDto {
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(9) @IsIn(RoleCodes as unknown as string[], { each: true })
  toRoles!: string[];
  @IsString() @Length(3, 120) title!: string;
}

export class PlanQueryDto {
  @IsOptional() @IsUUID() termId?: string;
  @IsOptional() @IsUUID() classId?: string;
  @IsOptional() @IsUUID() teacherId?: string;
  @IsOptional() @IsUUID() learningAreaId?: string;
  @IsOptional() @IsIn(['draft', 'submitted', 'approved', 'returned']) status?: string;
  @IsOptional() @Type(() => Number) @Min(1) @Max(14) @IsInt() week?: number;
}

export class ExportQueryDto {
  @IsUUID() termId!: string;
  @IsOptional() @IsUUID() classId?: string;
}
