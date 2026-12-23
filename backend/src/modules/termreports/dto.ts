import { Type } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsIn, IsNumber, IsOptional, IsString, IsUUID, Length, ValidateNested } from 'class-validator';

// Ranges are checked in termreports.calc (checkMarkValue) so the message says which mark is wrong.
// Sets the whole list of teachers for one paper of a subject in a class. An empty list clears that paper.
export class SetAssignmentDto {
  @IsUUID() classId!: string;
  @IsUUID() learningAreaId!: string;
  @IsIn([1, 2]) paper!: 1 | 2;
  @IsArray() @ArrayMaxSize(50) @IsUUID(undefined, { each: true }) teacherUserIds!: string[];
}

export class AssignmentQueryDto {
  @IsOptional() @IsUUID() classId?: string;
}

export class SubjectQueryDto {
  @IsUUID() classId!: string;
  @IsUUID() learningAreaId!: string;
  @IsUUID() termId!: string;
}

export class TermQueryDto {
  @IsUUID() termId!: string;
}

export class ClassTermQueryDto {
  @IsUUID() classId!: string;
  @IsUUID() termId!: string;
}

export class MarkRowDto {
  @IsUUID() learnerId!: string;
  // AOIs are per paper. A teacher may send only the fields of their own paper; the rest are checked on save.
  @IsOptional() @IsNumber() aoi1_p1?: number | null;
  @IsOptional() @IsNumber() aoi2_p1?: number | null;
  @IsOptional() @IsNumber() aoi3_p1?: number | null;
  @IsOptional() @IsNumber() aoi1_p2?: number | null;
  @IsOptional() @IsNumber() aoi2_p2?: number | null;
  @IsOptional() @IsNumber() aoi3_p2?: number | null;
  @IsOptional() @IsNumber() mot1?: number | null;
  @IsOptional() @IsNumber() mot2?: number | null;
  @IsOptional() @IsNumber() eot1?: number | null;
  @IsOptional() @IsNumber() eot2?: number | null;
}

export class SaveMarksDto {
  @IsUUID() classId!: string;
  @IsUUID() learningAreaId!: string;
  @IsUUID() termId!: string;
  @IsArray() @ArrayMaxSize(300) @ValidateNested({ each: true }) @Type(() => MarkRowDto) rows!: MarkRowDto[];
}

// A request names the class, subject, paper and the teacher whose paper it is.
export class RequestDelegationDto {
  @IsUUID() classId!: string;
  @IsUUID() learningAreaId!: string;
  @IsUUID() termId!: string;
  @IsIn([1, 2]) paper!: 1 | 2;
  @IsUUID() teacherUserId!: string;
  @IsString() @Length(5, 300) reason!: string;
}

export class DecisionDto {
  @IsOptional() @IsString() @Length(0, 300) note?: string;
}

export class StageDto {
  @IsUUID() classId!: string;
  @IsUUID() termId!: string;
}

export class CommentDto {
  @IsUUID() learnerId!: string;
  @IsUUID() termId!: string;
  @IsOptional() @IsString() @Length(0, 400) classTeacherComment?: string;
  @IsOptional() @IsString() @Length(0, 400) headTeacherComment?: string;
}

export class ReportQueryDto {
  @IsUUID() termId!: string;
  @IsIn(['MOT', 'EOT']) reportType!: 'MOT' | 'EOT';
  @IsOptional() @IsUUID() learnerId?: string;
}

export class PrintDto {
  @IsUUID() termId!: string;
  @IsIn(['MOT', 'EOT']) reportType!: 'MOT' | 'EOT';
  @IsIn(['learner', 'stream', 'class', 'all']) scope!: 'learner' | 'stream' | 'class' | 'all';
  @IsOptional() @IsUUID() learnerId?: string;
  @IsOptional() @IsUUID() classId?: string;
  @IsOptional() @IsString() @Length(1, 12) level?: string;
}
