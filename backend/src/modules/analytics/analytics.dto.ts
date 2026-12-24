import { ArrayMaxSize, ArrayMinSize, IsArray, IsIn, IsOptional, IsString, IsUUID, Length } from 'class-validator';
import { RoleCodes } from '../../common/permissions';

// Parent accounts never receive school-wide figures, so they are not offered as a share target.
export const SHARE_ROLES = RoleCodes.filter((r) => r !== 'parent') as unknown as string[];

// Without a term, the current term is used.
export class TermQueryDto {
  @IsOptional() @IsUUID() termId?: string;
}

// The summary text is built on the server from what the sharer can see. The sharer only chooses who gets it.
export class ShareSummaryDto {
  @IsOptional() @IsUUID() termId?: string;
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(9) @IsIn(SHARE_ROLES, { each: true }) toRoles!: string[];
  @IsString() @Length(3, 120) title!: string;
}
