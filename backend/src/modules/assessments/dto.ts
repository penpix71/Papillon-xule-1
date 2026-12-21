import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsDateString,
  IsIn,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  Length,
  Max,
  Min,
  ValidateNested,
} from 'class-validator';

export class CreateAssessmentDto {
  @IsUUID() classId!: string;
  @IsUUID() learningAreaId!: string;
  @IsOptional() @IsUUID() termId?: string;
  @IsString() @Length(2, 80) title!: string;
  @IsOptional() @IsIn(['test', 'exam', 'project', 'cat']) kind?: string;
  @IsInt() @Min(1) @Max(200) maxScore!: number;
  @IsInt() @Min(1) @Max(100) weight!: number;
}

export class MarkEntryDto {
  @IsUUID() learnerId!: string;
  @IsOptional() @IsNumber() @Min(0) score?: number | null;
  @IsOptional() @IsBoolean() absent?: boolean;
  @IsOptional() @IsDateString() baseUpdatedAt?: string;
}

export class EnterMarksDto {
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(300) @ValidateNested({ each: true }) @Type(() => MarkEntryDto)
  entries!: MarkEntryDto[];
}

export class ReopenDto {
  @IsString() @Length(10, 300) reason!: string;
}
