import { ArrayMaxSize, ArrayMinSize, IsArray, IsBoolean, IsIn, IsInt, IsOptional, IsString, IsUUID, Length, Matches, Max, Min } from 'class-validator';
import { RoleCodes } from '../../common/permissions';

export const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

export class RouteDto {
  @IsString() @Length(2, 60) name!: string;
  @IsString() @Length(2, 20) vehicleReg!: string;
  @IsString() @Length(2, 80) driverName!: string;
  @IsOptional() @IsString() @Length(9, 20) driverPhone?: string;
  @IsInt() @Min(1) @Max(200) capacity!: number;
}

export class UpdateRouteDto {
  @IsOptional() @IsString() @Length(2, 60) name?: string;
  @IsOptional() @IsString() @Length(2, 20) vehicleReg?: string;
  @IsOptional() @IsString() @Length(2, 80) driverName?: string;
  @IsOptional() @IsString() @Length(9, 20) driverPhone?: string;
  @IsOptional() @IsInt() @Min(1) @Max(200) capacity?: number;
  @IsOptional() @IsBoolean() active?: boolean;
}

export class StopDto {
  @IsString() @Length(2, 80) name!: string;
  @IsInt() @Min(0) @Max(99) sortOrder!: number;
  @IsOptional() @Matches(TIME_RE) pickupTime?: string;
}

export class UpdateStopDto {
  @IsOptional() @IsString() @Length(2, 80) name?: string;
  @IsOptional() @IsInt() @Min(0) @Max(99) sortOrder?: number;
  @IsOptional() @Matches(TIME_RE) pickupTime?: string;
}

export class RiderDto {
  @IsUUID() learnerId!: string;
  @IsUUID() routeId!: string;
  @IsUUID() stopId!: string;
  @IsOptional() @IsUUID() termId?: string;
  @Matches(DATE_RE) fromOn!: string;
}

export class ReleaseRiderDto {
  @Matches(DATE_RE) releasedOn!: string;
}

export class RouteMessageDto {
  @IsString() @Length(5, 400) body!: string;
}

export class RouteShareDto {
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(9) @IsIn(RoleCodes as unknown as string[], { each: true })
  toRoles!: string[];
  @IsString() @Length(3, 120) title!: string;
}
