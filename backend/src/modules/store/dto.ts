import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsDateString,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Length,
  Max,
  Min,
  ValidateNested,
} from 'class-validator';
import { RoleCodes } from '../../common/permissions';

export class CreateStoreItemDto {
  @IsString() @Length(2, 120) name!: string;
  @IsOptional() @IsString() @Length(2, 40) category?: string;
  @IsString() @Length(1, 20) unit!: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(0) @Max(99999) reorderLevel?: number;
}

export class UpdateStoreItemDto {
  @IsOptional() @IsString() @Length(2, 120) name?: string;
  @IsOptional() @IsString() @Length(0, 40) category?: string;
  @IsOptional() @IsString() @Length(1, 20) unit?: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(0) @Max(99999) reorderLevel?: number;
}

// A goods receipt for one item. The unit cost is in whole shillings.
export class ReceiveStoreDto {
  @Type(() => Number) @IsInt() @Min(1) @Max(99999) quantity!: number;
  @Type(() => Number) @IsInt() @Min(0) @Max(10_000_000) unitCost!: number;
  @IsString() @Length(2, 120) supplier!: string;
  @IsOptional() @IsString() @Length(1, 60) deliveryNote?: string;
  @IsOptional() @IsDateString() receivedOn?: string;
}

// A stock count that changes the quantity directly. Needs approval, and a reason is kept in the log.
export class AdjustStoreDto {
  @Type(() => Number) @IsInt() @Min(0) @Max(99999) newQuantity!: number;
  @IsString() @Length(3, 300) reason!: string;
}

export class RequisitionLineDto {
  @IsUUID() itemId!: string;
  @Type(() => Number) @IsInt() @Min(1) @Max(99999) quantity!: number;
}

export class CreateRequisitionDto {
  @IsString() @Length(2, 60) department!: string;
  @IsOptional() @IsString() @Length(0, 300) note?: string;
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(40) @ValidateNested({ each: true }) @Type(() => RequisitionLineDto)
  lines!: RequisitionLineDto[];
}

export class ApproveRequisitionDto {
  @IsOptional() @IsString() @Length(0, 300) note?: string;
}

export class RejectRequisitionDto {
  @IsString() @Length(3, 300) reason!: string;
}

export const REQUISITION_STATUSES = ['pending', 'approved', 'rejected', 'all'] as const;

// Share a record with other roles. The note goes to their inbox (messaging share); the body is built on the server.
export class ShareRecordDto {
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(9) @IsIn(RoleCodes as unknown as string[], { each: true })
  toRoles!: string[];
  @IsString() @Length(3, 120) title!: string;
}
