import { IsDateString, IsIn, IsOptional, IsString, IsUUID, Length } from 'class-validator';
import { ACTION_TYPES, INCIDENT_TYPES } from './discipline.entities';

export class CreateIncidentDto {
  @IsUUID() learnerId!: string;
  @IsDateString() occurredOn!: string;
  @IsIn(Object.keys(INCIDENT_TYPES)) type!: string;
  @IsString() @Length(5, 2000) description!: string;
}

export class UpdateIncidentDto {
  @IsOptional() @IsDateString() occurredOn?: string;
  @IsOptional() @IsIn(Object.keys(INCIDENT_TYPES)) type?: string;
  @IsOptional() @IsString() @Length(5, 2000) description?: string;
}

export class DecideDto {
  @IsIn(Object.keys(ACTION_TYPES)) actionType!: string;
  // Defaults to today when left out.
  @IsOptional() @IsDateString() decidedOn?: string;
  @IsOptional() @IsString() @Length(0, 1000) notes?: string;
}

// Voiding keeps the record. The reason is required, because the record stays visible and the reason explains why.
export class VoidDto {
  @IsString() @Length(5, 300) reason!: string;
}
