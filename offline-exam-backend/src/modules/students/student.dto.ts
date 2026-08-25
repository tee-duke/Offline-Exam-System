import { ApiProperty, ApiPropertyOptional, OmitType, PartialType } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  IsBoolean,
  IsEnum,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateIf,
} from 'class-validator';
import { normalizeRegistrationNumber } from './student.utils';

const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);
const optionalPin = ({ value }: { value: unknown }) =>
  typeof value === 'string' && value.trim() === '' ? undefined : typeof value === 'string' ? value.trim() : value;

export class StudentIdParamDto {
  @ApiProperty({ example: 'cm0student000000000000001' })
  @IsString()
  @Matches(/^c[a-z0-9]{20,31}$/, { message: 'id must be a valid student identifier' })
  id!: string;
}

export class CreateStudentDto {
  @ApiProperty({ example: 'STU001', description: 'Normalized to uppercase with whitespace removed.' })
  @Transform(({ value }) => (typeof value === 'string' ? normalizeRegistrationNumber(value) : value))
  @IsString()
  @MinLength(2)
  @MaxLength(50)
  @Matches(/^[A-Z0-9][A-Z0-9._/-]*$/, { message: 'registrationNumber contains unsupported characters' })
  registrationNumber!: string;

  @ApiProperty({ example: 'Ada' })
  @Transform(trim)
  @IsString()
  @MinLength(1)
  @MaxLength(100)
  @Matches(/^[\p{L}][\p{L}\p{M}' .-]*$/u, { message: 'firstName contains unsupported characters' })
  firstName!: string;

  @ApiProperty({ example: 'Okafor' })
  @Transform(trim)
  @IsString()
  @MinLength(1)
  @MaxLength(100)
  @Matches(/^[\p{L}][\p{L}\p{M}' .-]*$/u, { message: 'lastName contains unsupported characters' })
  lastName!: string;

  @ApiProperty({ example: 'SS2' })
  @Transform(trim)
  @IsString()
  @MinLength(1)
  @MaxLength(50)
  classLevel!: string;

  @ApiPropertyOptional({ example: '2468', description: 'Optional 4–12 digit PIN, stored only as an Argon2 hash.' })
  @Transform(optionalPin)
  @IsOptional()
  @Matches(/^\d{4,12}$/, { message: 'pin must contain 4 to 12 digits' })
  pin?: string;

  @ApiPropertyOptional({ default: true })
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

export class UpdateStudentDto extends PartialType(OmitType(CreateStudentDto, ['isActive'] as const)) {}

export enum StudentSortField {
  REGISTRATION_NUMBER = 'registrationNumber',
  FIRST_NAME = 'firstName',
  LAST_NAME = 'lastName',
  CLASS_LEVEL = 'classLevel',
  CREATED_AT = 'createdAt',
}

export enum SortDirection {
  ASC = 'asc',
  DESC = 'desc',
}

export class StudentListQueryDto {
  @ApiPropertyOptional({ minimum: 1, default: 1 })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page = 1;

  @ApiPropertyOptional({ minimum: 1, maximum: 100, default: 25 })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  pageSize = 25;

  @ApiPropertyOptional({ description: 'Searches registration number, first name, and last name.' })
  @Transform(trim)
  @IsOptional()
  @IsString()
  @MaxLength(100)
  search?: string;

  @ApiPropertyOptional()
  @Transform(trim)
  @IsOptional()
  @IsString()
  @MaxLength(50)
  classLevel?: string;

  @ApiPropertyOptional({ enum: ['true', 'false'] })
  @Transform(({ value }) => (value === 'true' ? true : value === 'false' ? false : value))
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;

  @ApiPropertyOptional({ enum: StudentSortField, default: StudentSortField.REGISTRATION_NUMBER })
  @IsOptional()
  @IsEnum(StudentSortField)
  sortBy: StudentSortField = StudentSortField.REGISTRATION_NUMBER;

  @ApiPropertyOptional({ enum: SortDirection, default: SortDirection.ASC })
  @IsOptional()
  @IsEnum(SortDirection)
  sortDirection: SortDirection = SortDirection.ASC;
}

export class ResultPaginationQueryDto {
  @ApiPropertyOptional({ minimum: 1, default: 1 })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page = 1;

  @ApiPropertyOptional({ minimum: 1, maximum: 100, default: 25 })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  pageSize = 25;
}

export class UpdateStudentPinDto {
  @ApiProperty({ enum: ['SET', 'REMOVE'] })
  @IsIn(['SET', 'REMOVE'])
  operation!: 'SET' | 'REMOVE';

  @ApiPropertyOptional({ example: '2468', description: 'Required for SET and forbidden from logs/responses.' })
  @ValidateIf((value: UpdateStudentPinDto) => value.operation === 'SET')
  @IsString()
  @Matches(/^\d{4,12}$/, { message: 'pin must contain 4 to 12 digits' })
  pin?: string;
}
