import { ArrayMaxSize, ArrayUnique, IsArray, IsIn, IsOptional, IsString, IsUUID, Length, Matches } from 'class-validator';
import { EXAM_LEVELS, ExamLevel } from './uneb.entities';

export class CreateBatchDto {
  @IsUUID() yearId!: string;
  @IsIn(EXAM_LEVELS as unknown as string[]) examLevel!: ExamLevel;
}

// Index numbers are issued by UNEB. Letters, digits, slashes and hyphens only. An empty value clears it.
const INDEX_PATTERN = /^([A-Za-z0-9/-]{3,24})?$/;
const INDEX_MESSAGE = 'Index number may use letters, digits, / and - only (3 to 24 characters)';

export class AddCandidateDto {
  @IsUUID() learnerId!: string;
  @IsOptional() @IsString() @Matches(INDEX_PATTERN, { message: INDEX_MESSAGE }) indexNumber?: string;
  // Needed only after the batch is submitted. The head teacher gives the reason for the change.
  @IsOptional() @IsString() @Length(5, 300) reason?: string;
}

export class UpdateCandidateDto {
  @IsOptional() @IsString() @Matches(INDEX_PATTERN, { message: INDEX_MESSAGE }) indexNumber?: string;
  @IsOptional() @IsString() @Length(5, 300) reason?: string;
}

export class SetSubjectsDto {
  @IsArray() @ArrayMaxSize(30) @ArrayUnique() @IsUUID('all', { each: true }) learningAreaIds!: string[];
  @IsOptional() @IsString() @Length(5, 300) reason?: string;
}

export class SubmitDto {
  // The reference UNEB or the registrar gives for this submission, if there is one.
  @IsOptional() @IsString() @Length(1, 60) submissionRef?: string;
}
