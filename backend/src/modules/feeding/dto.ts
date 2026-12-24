import { ArrayMaxSize, ArrayMinSize, IsArray, IsIn, IsInt, IsOptional, IsString, Length, Matches, Max, Min } from 'class-validator';
import { RoleCodes } from '../../common/permissions';
import { MEALS, Meal } from './feeding.entities';

export const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export class MenuDto {
  @Matches(DATE_RE) onDate!: string;
  @IsIn(MEALS as unknown as string[]) meal!: Meal;
  @IsString() @Length(2, 300) description!: string;
  // Whole UGX per plate. Null or absent leaves the meal unpriced.
  @IsOptional() @IsInt() @Min(0) @Max(5000000) costPerPlate?: number | null;
}

export class ServingDto {
  @Matches(DATE_RE) onDate!: string;
  @IsIn(MEALS as unknown as string[]) meal!: Meal;
  @IsInt() @Min(0) @Max(100000) platesPrepared!: number;
  @IsInt() @Min(0) @Max(100000) platesServed!: number;
  @IsOptional() @IsString() @Length(0, 200) note?: string;
}

export class FeedingShareDto {
  @Matches(DATE_RE) from!: string;
  @Matches(DATE_RE) to!: string;
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(9) @IsIn(RoleCodes as unknown as string[], { each: true })
  toRoles!: string[];
  @IsString() @Length(3, 120) title!: string;
}
