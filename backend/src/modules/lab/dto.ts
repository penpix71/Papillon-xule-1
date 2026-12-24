import { Type } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsDateString, IsIn, IsInt, IsOptional, IsString, IsUUID, Length, Max, Min } from 'class-validator';
import { RoleCodes } from '../../common/permissions';

export const LAB_CATEGORIES = ['apparatus', 'chemical', 'consumable'] as const;
export const PRACTICAL_STATUSES = ['planned', 'done', 'cancelled'] as const;

export class CreateLabItemDto {
  @IsString() @Length(2, 120) name!: string;
  @IsIn(LAB_CATEGORIES as unknown as string[]) category!: string;
  @IsString() @Length(1, 20) unit!: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(0) @Max(99999) minimumLevel?: number;
  // Stock already on the shelf when the item is first entered.
  @IsOptional() @Type(() => Number) @IsInt() @Min(0) @Max(99999) openingQuantity?: number;
  @IsOptional() @IsString() @Length(1, 60) location?: string;
  @IsOptional() @IsString() @Length(1, 300) hazard?: string;
}

export class UpdateLabItemDto {
  @IsOptional() @IsString() @Length(2, 120) name?: string;
  @IsOptional() @IsIn(LAB_CATEGORIES as unknown as string[]) category?: string;
  @IsOptional() @IsString() @Length(1, 20) unit?: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(0) @Max(99999) minimumLevel?: number;
  @IsOptional() @IsString() @Length(1, 60) location?: string;
  @IsOptional() @IsString() @Length(1, 300) hazard?: string;
}

export class ReceiveLabDto {
  @Type(() => Number) @IsInt() @Min(1) @Max(99999) quantity!: number;
  @IsOptional() @IsString() @Length(1, 300) note?: string;
}

// A physical count. The stock is set to what was counted, and the note says why it changed.
export class CountLabDto {
  @Type(() => Number) @IsInt() @Min(0) @Max(99999) countedQuantity!: number;
  @IsString() @Length(3, 300) note!: string;
}

export class LabMoveDto {
  @IsUUID() practicalId!: string;
  @Type(() => Number) @IsInt() @Min(1) @Max(99999) quantity!: number;
}

export class CreatePracticalDto {
  @IsUUID() classId!: string;
  @IsString() @Length(2, 60) subject!: string;
  @IsString() @Length(3, 120) title!: string;
  @IsDateString() practicalOn!: string;
}

export class UpdatePracticalDto {
  @IsOptional() @IsIn(PRACTICAL_STATUSES as unknown as string[]) status?: string;
  @IsOptional() @IsString() @Length(3, 120) title?: string;
  @IsOptional() @IsDateString() practicalOn?: string;
  @IsOptional() @IsString() @Length(0, 1000) notes?: string;
}

// Share a record with other roles. The note goes to their inbox (messaging share); the body is built on the server.
export class ShareRecordDto {
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(9) @IsIn(RoleCodes as unknown as string[], { each: true })
  toRoles!: string[];
  @IsString() @Length(3, 120) title!: string;
}
