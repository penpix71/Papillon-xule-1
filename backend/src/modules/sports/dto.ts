import { Type } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsDateString, IsIn, IsInt, IsOptional, IsString, IsUUID, Length, Max, Min } from 'class-validator';
import { RoleCodes } from '../../common/permissions';

export const FIXTURE_STATUSES = ['planned', 'played', 'cancelled'] as const;

export class CreateTeamDto {
  @IsString() @Length(2, 80) name!: string;
  @IsString() @Length(2, 40) sport!: string;
  @IsOptional() @IsString() @Length(2, 80) coach?: string;
  @IsOptional() @IsString() @Length(0, 500) notes?: string;
}

export class UpdateTeamDto {
  @IsOptional() @IsString() @Length(2, 80) name?: string;
  @IsOptional() @IsString() @Length(2, 40) sport?: string;
  @IsOptional() @IsString() @Length(0, 80) coach?: string;
  @IsOptional() @IsString() @Length(0, 500) notes?: string;
}

export class AddMemberDto {
  @IsUUID() learnerId!: string;
  @IsOptional() @IsString() @Length(1, 40) position?: string;
}

export class CreateFixtureDto {
  @IsString() @Length(2, 80) opponent!: string;
  @IsOptional() @IsString() @Length(1, 80) venue?: string;
  @IsDateString() fixtureOn!: string;
}

export class UpdateFixtureDto {
  @IsOptional() @IsString() @Length(2, 80) opponent?: string;
  @IsOptional() @IsString() @Length(0, 80) venue?: string;
  @IsOptional() @IsDateString() fixtureOn?: string;
  @IsOptional() @IsIn(FIXTURE_STATUSES as unknown as string[]) status?: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(0) @Max(999) ourScore?: number;
  @IsOptional() @Type(() => Number) @IsInt() @Min(0) @Max(999) theirScore?: number;
}

// A text to the guardians of a team's active members. Each phone number gets it once.
export class MessageTeamDto {
  @IsString() @Length(1, 480) body!: string;
}

// Share a record with other roles. The note goes to their inbox (messaging share); the body is built on the server.
export class ShareRecordDto {
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(9) @IsIn(RoleCodes as unknown as string[], { each: true })
  toRoles!: string[];
  @IsString() @Length(3, 120) title!: string;
}
