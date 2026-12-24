import { ArrayMinSize, IsArray, IsEmail, IsIn, IsOptional, IsString, Length, Matches } from 'class-validator';
import { RoleCodes } from '../../common/permissions';

// Roles a person can ask for when they sign up. The school gives head teacher and IT admin itself.
export const SIGNUP_ROLES = [
  'teacher',
  'class_teacher',
  'hod',
  'dos',
  'bursar',
  'registrar',
  'nurse',
  'librarian',
  'storekeeper',
  'warden',
  'counsellor',
  'lab_technician',
  'sports_master',
  'transport_officer',
] as const;

export class SignupDto {
  @IsString() @Length(4, 60) schoolCode!: string;
  @IsString() @Length(3, 120) fullName!: string;
  @IsEmail() email!: string;
  @IsOptional() @IsString() @Length(0, 30) phone?: string;
  @IsString() @Length(8, 200) password!: string;
  @IsIn(SIGNUP_ROLES as unknown as string[]) requestedRole!: string;
  @IsOptional() @IsString() @Length(0, 500) note?: string;
}

export class LoginDto {
  @IsEmail() email!: string;
  @IsString() @Length(1, 200) password!: string;
}

export class CreateUserDto {
  @IsEmail() email!: string;
  @IsString() @Length(3, 120) fullName!: string;
  @IsOptional() @IsString() @Length(0, 30) phone?: string;
  @IsString() @Length(8, 200) password!: string;
  @IsArray() @ArrayMinSize(1) @IsIn(RoleCodes as unknown as string[], { each: true }) roles!: string[];
}

export class AssignRolesDto {
  @IsArray() @ArrayMinSize(1) @IsIn(RoleCodes as unknown as string[], { each: true }) roles!: string[];
}

export class SetStatusDto {
  @IsIn(['active', 'disabled']) status!: string;
}

export class ChangePasswordDto {
  @IsString() @Length(1, 200) currentPassword!: string;
  @IsString() @Length(8, 200) newPassword!: string;
}

export class ResetRequestDto {
  @IsEmail() email!: string;
}

export class ResetConfirmDto {
  @IsEmail() email!: string;
  @Matches(/^\d{6}$/, { message: 'The code is six digits' }) code!: string;
  @IsString() @Length(8, 200) newPassword!: string;
}
