import { IsOptional, IsUUID } from 'class-validator';

// Links a parent account (which must hold the Parent role) to a learner.
export class LinkParentDto {
  @IsUUID() userId!: string;
  @IsUUID() learnerId!: string;
}

export class LinkQueryDto {
  @IsUUID() learnerId!: string;
}

// Without a term, the current term is used for the attendance register.
export class TermQueryDto {
  @IsOptional() @IsUUID() termId?: string;
}
