import { ArrayMaxSize, ArrayMinSize, IsArray, IsIn, IsNumber, IsOptional, IsString, IsUUID, Length, Matches, Max, Min } from 'class-validator';
import { RoleCodes } from '../../common/permissions';
import { SICKBAY_OUTCOMES } from './sickbay.entities';

export const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export class VisitDto {
  @IsUUID() learnerId!: string;
  @IsOptional() @Matches(DATE_RE) visitedOn?: string;
  @IsString() @Length(3, 300) complaint!: string;
  // Plausible range for a learner's temperature in Celsius. Outside it, the value is most likely a typing error.
  @IsOptional() @IsNumber() @Min(30) @Max(45) temperatureC?: number;
  @IsOptional() @IsString() @Length(0, 2000) treatment?: string;
}

export class UpdateVisitDto {
  @IsOptional() @IsString() @Length(3, 300) complaint?: string;
  @IsOptional() @IsNumber() @Min(30) @Max(45) temperatureC?: number;
  @IsOptional() @IsString() @Length(0, 2000) treatment?: string;
}

export class DischargeDto {
  @IsIn(SICKBAY_OUTCOMES as unknown as string[]) outcome!: string;
  @IsOptional() @Matches(DATE_RE) dischargedOn?: string;
  @IsOptional() @IsString() @Length(0, 2000) treatment?: string;
}

export class VisitShareDto {
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(9) @IsIn(RoleCodes as unknown as string[], { each: true })
  toRoles!: string[];
  @IsString() @Length(3, 120) title!: string;
}
