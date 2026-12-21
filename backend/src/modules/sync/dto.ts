import { ArrayMaxSize, ArrayMinSize, IsArray, IsIn, IsObject, IsString, Length, ValidateNested } from 'class-validator';
import { Type } from 'class-transformer';

export class SyncItemDto {
  @IsString() @Length(8, 80) clientId!: string;
  @IsIn(['attendance', 'marks']) kind!: 'attendance' | 'marks';
  @IsObject() payload!: Record<string, unknown>;
}

export class SyncBatchDto {
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(100) @ValidateNested({ each: true }) @Type(() => SyncItemDto)
  items!: SyncItemDto[];
}
