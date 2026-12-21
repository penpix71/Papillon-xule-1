import { Type } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsDateString, IsIn, IsOptional, IsUUID, ValidateNested } from 'class-validator';

export class RegisterEntryDto {
  @IsUUID() learnerId!: string;
  @IsIn(['present', 'absent', 'late', 'excused']) status!: 'present' | 'absent' | 'late' | 'excused';
  // The updatedAt the device last saw for this row. If the server has moved on, the row is refused.
  @IsOptional() @IsDateString() baseUpdatedAt?: string;
}

export class SaveRegisterDto {
  @IsUUID() classId!: string;
  @IsDateString() date!: string;
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(200) @ValidateNested({ each: true }) @Type(() => RegisterEntryDto)
  entries!: RegisterEntryDto[];
}
