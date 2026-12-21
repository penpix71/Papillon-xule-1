import { Type } from 'class-transformer';
import { IsBoolean, IsDateString, IsIn, IsOptional, IsString, IsUUID, Length, Min } from 'class-validator';

export class CreateApplicationDto {
  @IsString() @Length(2, 40) firstName!: string;
  @IsString() @Length(2, 40) lastName!: string;
  @IsIn(['female', 'male']) gender!: 'female' | 'male';
  @IsOptional() @IsDateString() dateOfBirth?: string;
  @IsUUID() requestedClassId!: string;
  @IsOptional() @IsBoolean() boarding?: boolean;
  @IsOptional() @IsString() @Length(0, 120) previousSchool?: string;
  @IsString() @Length(3, 80) guardianName!: string;
  @IsString() @Length(3, 30) guardianRelationship!: string;
  @IsString() @Length(9, 20) guardianPhone!: string;
  @IsOptional() @IsString() @Length(0, 120) guardianEmail?: string;
  // Parental consent must be recorded before the application is saved.
  @IsBoolean() consentGiven!: boolean;
}

export class DocumentsDto {
  @IsOptional() @IsBoolean() birthCertificate?: boolean;
  @IsOptional() @IsBoolean() previousReport?: boolean;
  @IsOptional() @IsBoolean() passportPhoto?: boolean;
}

export class ApproveApplicationDto {
  @IsUUID() classId!: string;
  @IsOptional() @IsDateString() enrolledOn?: string;
}

export class ReasonDto {
  @IsString() @Length(3, 300) reason!: string;
}

export class ListApplicationsQuery {
  @IsOptional() @IsIn(['documents_pending', 'ready', 'approved', 'rejected', 'withdrawn']) status?: string;
  @IsOptional() @Type(() => Number) @Min(1) page?: number;
}
