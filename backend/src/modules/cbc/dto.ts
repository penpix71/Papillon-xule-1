import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Length,
  Min,
  ValidateIf,
  ValidateNested,
} from 'class-validator';
import { RoleCodes } from '../../common/permissions';

export class ScaleLabelDto {
  @IsString() @Length(1, 8) code!: string;
  @IsString() @Length(1, 40) label!: string;
}

export class ScaleDto {
  @IsArray() @ArrayMinSize(2) @ArrayMaxSize(6) @ValidateNested({ each: true }) @Type(() => ScaleLabelDto)
  labels!: ScaleLabelDto[];
}

export class SheetQueryDto {
  @IsUUID() classId!: string;
  @IsUUID() termId!: string;
  @IsUUID() learningAreaId!: string;
}

export class CreateStrandDto {
  @IsUUID() classId!: string;
  @IsUUID() termId!: string;
  @IsUUID() learningAreaId!: string;
  @IsString() @Length(2, 120) name!: string;
  @IsOptional() @IsInt() @Min(0) ordinal?: number;
}

export class UpdateStrandDto {
  @IsOptional() @IsString() @Length(2, 120) name?: string;
  @IsOptional() @IsInt() @Min(0) ordinal?: number;
}

export class CreateSubStrandDto {
  @IsString() @Length(2, 160) name!: string;
  @IsOptional() @IsInt() @Min(0) ordinal?: number;
}

export class UpdateSubStrandDto {
  @IsOptional() @IsString() @Length(2, 160) name?: string;
  @IsOptional() @IsInt() @Min(0) ordinal?: number;
}

export class RatingEntryDto {
  @IsUUID() learnerId!: string;
  @IsUUID() subStrandId!: string;
  // null removes the learner's rating on that sub-strand. Anything else must be a code on the school's scale.
  @ValidateIf((o: RatingEntryDto) => o.rating !== null) @IsString() @Length(1, 8)
  rating!: string | null;
}

export class RatingsDto {
  @IsUUID() termId!: string;
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(500) @ValidateNested({ each: true }) @Type(() => RatingEntryDto)
  entries!: RatingEntryDto[];
}

export class CommentDto {
  @IsUUID() termId!: string;
  @IsUUID() learnerId!: string;
  @IsString() @Length(0, 1000) comment!: string;
}

export class TermOnlyQueryDto {
  @IsUUID() termId!: string;
}

export class ShareReportDto {
  @IsUUID() termId!: string;
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(9) @IsIn(RoleCodes as unknown as string[], { each: true })
  toRoles!: string[];
  @IsString() @Length(3, 120) title!: string;
}

// One subject at a time, so every row in the file shares the same strands.
export class CbcExportQueryDto {
  @IsUUID() termId!: string;
  @IsUUID() classId!: string;
  @IsUUID() learningAreaId!: string;
}
