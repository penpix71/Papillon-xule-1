import { Type } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsBoolean, IsIn, IsString, Length, ValidateNested } from 'class-validator';
import { RoleCodes } from '../permissions';

export class GrantChangeDto {
  @IsIn(RoleCodes as unknown as string[]) roleCode!: string;
  @IsString() @Length(3, 60) permission!: string;
  @IsBoolean() granted!: boolean;
}

export class SetGrantsDto {
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(300) @ValidateNested({ each: true }) @Type(() => GrantChangeDto)
  changes!: GrantChangeDto[];
}
