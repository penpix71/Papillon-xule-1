import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsDateString,
  IsIn,
  IsOptional,
  IsString,
  IsUUID,
  Length,
  ValidateNested,
} from 'class-validator';

export class GuardianInputDto {
  @IsString() @Length(3, 80) name!: string;
  @IsString() @Length(3, 30) relationship!: string;
  @IsString() @Length(9, 20) phone!: string;
  @IsOptional() @IsString() @Length(0, 120) email?: string;
  @IsOptional() @IsBoolean() isPrimary?: boolean;
  @IsOptional() @IsBoolean() receivesSms?: boolean;
}

export class CreateLearnerDto {
  @IsString() @Length(2, 40) firstName!: string;
  @IsString() @Length(2, 40) lastName!: string;
  @IsOptional() @IsString() @Length(0, 60) otherNames?: string;
  @IsIn(['female', 'male']) gender!: 'female' | 'male';
  @IsOptional() @IsDateString() dateOfBirth?: string;
  @IsUUID() classId!: string;
  @IsOptional() @IsBoolean() boarding?: boolean;
  @IsOptional() @IsString() @Length(0, 120) previousSchool?: string;
  @IsOptional() @IsDateString() enrolledOn?: string;
  // Must be true. The service refuses to enrol without it.
  @IsBoolean() consentGiven!: boolean;
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(4) @ValidateNested({ each: true }) @Type(() => GuardianInputDto)
  guardians!: GuardianInputDto[];
}

export class UpdateLearnerDto {
  @IsOptional() @IsString() @Length(2, 40) firstName?: string;
  @IsOptional() @IsString() @Length(2, 40) lastName?: string;
  @IsOptional() @IsString() @Length(0, 60) otherNames?: string;
  @IsOptional() @IsDateString() dateOfBirth?: string;
  @IsOptional() @IsBoolean() boarding?: boolean;
  @IsOptional() @IsString() @Length(0, 120) previousSchool?: string;
}

export class TransferDto {
  @IsUUID() classId!: string;
}

export class LearnerStatusDto {
  @IsIn(['active', 'transferred', 'left', 'graduated']) status!: string;
}

export class AddGuardianDto extends GuardianInputDto {}

export class UpdateGuardianDto {
  @IsOptional() @IsString() @Length(9, 20) phone?: string;
  @IsOptional() @IsString() @Length(0, 120) email?: string;
  @IsOptional() @IsBoolean() isPrimary?: boolean;
  @IsOptional() @IsBoolean() receivesSms?: boolean;
}

export class MedicalDto {
  @IsOptional() @IsString() @Length(0, 6) bloodGroup?: string;
  @IsOptional() @IsString() @Length(0, 500) allergies?: string;
  @IsOptional() @IsString() @Length(0, 500) conditions?: string;
  @IsOptional() @IsString() @Length(0, 500) medication?: string;
  @IsOptional() @IsString() @Length(0, 80) emergencyContactName?: string;
  @IsOptional() @IsString() @Length(0, 20) emergencyContactPhone?: string;
  @IsOptional() @IsString() @Length(0, 1000) notes?: string;
}
