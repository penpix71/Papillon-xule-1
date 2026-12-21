import { IsOptional, IsString, IsUUID, Length } from 'class-validator';

export class GenerateResultsDto {
  @IsUUID() classId!: string;
  @IsUUID() termId!: string;
}

export class RemarkDto {
  @IsOptional() @IsString() @Length(0, 400) classTeacherRemark?: string;
}

export class ApproveDto {
  @IsOptional() @IsString() @Length(0, 400) headRemark?: string;
}
