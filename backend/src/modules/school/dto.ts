import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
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

export const CLASS_LEVELS = ['Nursery', 'P1', 'P2', 'P3', 'P4', 'P5', 'P6', 'P7', 'S1', 'S2', 'S3', 'S4', 'S5', 'S6'] as const;

export class UpdateSchoolDto {
  @IsOptional() @IsString() @Length(2, 120) name?: string;
  @IsOptional() @IsString() @Length(0, 30) emisNumber?: string;
  @IsOptional() @IsString() @Length(0, 200) address?: string;
  @IsOptional() @IsString() @Length(0, 30) phone?: string;
  @IsOptional() @IsString() @Length(0, 120) headTeacherName?: string;
  @IsOptional() @IsString() @Length(1, 8) receiptPrefix?: string;
}

export class CreateYearDto {
  @IsString() @Length(4, 9) name!: string;
  @IsDateString() startsOn!: string;
  @IsDateString() endsOn!: string;
}

export class CreateTermDto {
  @IsUUID() yearId!: string;
  @IsString() @Length(3, 30) name!: string;
  @IsInt() @Min(1) @Max(3) ordinal!: number;
  @IsDateString() startsOn!: string;
  @IsDateString() endsOn!: string;
}

export class UpdateYearDto {
  @IsOptional() @IsString() @Length(4, 9) name?: string;
  @IsOptional() @IsDateString() startsOn?: string;
  @IsOptional() @IsDateString() endsOn?: string;
}

export class UpdateTermDto {
  @IsOptional() @IsString() @Length(3, 30) name?: string;
  @IsOptional() @IsInt() @Min(1) @Max(3) ordinal?: number;
  @IsOptional() @IsDateString() startsOn?: string;
  @IsOptional() @IsDateString() endsOn?: string;
}

export class CreateClassDto {
  @IsIn(CLASS_LEVELS as unknown as string[]) level!: string;
  @IsOptional() @IsString() @Length(1, 4) stream?: string;
  @IsString() @Length(2, 20) name!: string;
  @IsOptional() @IsUUID() classTeacherId?: string | null;
}

export class UpdateClassDto {
  @IsOptional() @IsIn(CLASS_LEVELS as unknown as string[]) level?: string;
  @IsOptional() @IsString() @Length(0, 4) stream?: string;
  @IsOptional() @IsUUID() classTeacherId?: string | null;
  @IsOptional() @IsString() @Length(2, 20) name?: string;
}

export class UpdateAreaDto {
  @IsOptional() @IsString() @Length(2, 16) code?: string;
  @IsOptional() @IsString() @Length(2, 80) name?: string;
  @IsOptional() @IsString() department?: string;
  @IsOptional() @IsIn(['UCE', 'UACE', 'PLE', 'CBC']) curriculum?: string;
  @IsOptional() @IsArray() levels?: string[] | null;
}

export class CreateAreaDto {
  @IsString() @Length(2, 16) code!: string;
  @IsString() @Length(2, 80) name!: string;
  @IsOptional() @IsString() department?: string;
  @IsOptional() @IsIn(['UCE', 'UACE', 'PLE', 'CBC']) curriculum?: string;
  @IsOptional() @IsArray() levels?: string[];
}

class GradeBandDto {
  @IsNumber() @Min(0) @Max(100) min!: number;
  @IsString() @Length(1, 4) grade!: string;
  @IsString() @Length(1, 30) label!: string;
}

export class GradeBandsDto {
  @IsArray() @ArrayMaxSize(20) @ValidateNested({ each: true }) @Type(() => GradeBandDto)
  bands!: GradeBandDto[];
}
