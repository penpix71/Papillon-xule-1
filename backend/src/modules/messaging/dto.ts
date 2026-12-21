import { ArrayMaxSize, ArrayMinSize, IsArray, IsIn, IsOptional, IsString, Length } from 'class-validator';
import { PAGE_CATALOG, RoleCodes } from '../../common/permissions';

export class SendSmsDto {
  @IsString() @Length(9, 20) to!: string;
  @IsString() @Length(1, 480) body!: string;
}

export class BroadcastDto {
  @IsString() @Length(1, 480) body!: string;
}

export class ShareDto {
  @IsIn(Object.keys(PAGE_CATALOG)) page!: string;
  @IsOptional() @IsString() @Length(1, 64) recordId?: string;
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(9) @IsIn(RoleCodes as unknown as string[], { each: true })
  toRoles!: string[];
  @IsString() @Length(3, 120) title!: string;
  @IsString() @Length(1, 2000) body!: string;
}

export class DeliveryDto {
  @IsString() providerRef!: string;
  @IsIn(['delivered', 'failed']) status!: 'delivered' | 'failed';
  @IsOptional() @IsString() reason?: string;
}
