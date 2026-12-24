import { IsDateString, IsOptional, IsString, IsUUID, Length } from 'class-validator';

export class CreateNoteDto {
  @IsUUID() learnerId!: string;
  @IsDateString() notedOn!: string;
  @IsString() @Length(5, 10000) body!: string;
}

export class UpdateNoteDto {
  @IsOptional() @IsDateString() notedOn?: string;
  @IsOptional() @IsString() @Length(5, 10000) body?: string;
}
