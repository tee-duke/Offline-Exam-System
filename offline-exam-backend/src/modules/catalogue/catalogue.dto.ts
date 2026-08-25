import { ApiProperty, ApiPropertyOptional, OmitType, PartialType } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  IsBoolean,
  IsEnum,
  IsInt,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';
import { normalizeCatalogueCode, normalizeCatalogueText } from './catalogue.utils';

const normalizedText = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? normalizeCatalogueText(value) : value;
const normalizedCode = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? normalizeCatalogueCode(value) : value;
const optionalDescription = ({ value }: { value: unknown }) =>
  typeof value === 'string' && value.trim() === '' ? undefined : normalizedText({ value });

export class CatalogueIdParamDto {
  @ApiProperty({ example: 'cm0catalogue000000000001' })
  @IsString()
  @Matches(/^c[a-z0-9]{20,31}$/, { message: 'id must be a valid identifier' })
  id!: string;
}

export class SubjectIdParamDto {
  @ApiProperty({ example: 'cm0subject00000000000001' })
  @IsString()
  @Matches(/^c[a-z0-9]{20,31}$/, { message: 'subjectId must be a valid identifier' })
  subjectId!: string;
}

export class ExaminationIdParamDto {
  @ApiProperty({ example: 'cm0examination0000000001' })
  @IsString()
  @Matches(/^c[a-z0-9]{20,31}$/, { message: 'examId must be a valid identifier' })
  examId!: string;
}

export class MappingParamDto extends ExaminationIdParamDto {
  @ApiProperty({ example: 'cm0subject00000000000001' })
  @IsString()
  @Matches(/^c[a-z0-9]{20,31}$/, { message: 'subjectId must be a valid identifier' })
  subjectId!: string;
}

export class MappingAvailabilityQueryDto {
  @ApiPropertyOptional({ minimum: 1, maximum: 100 })
  @Type(() => Number)
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(100)
  questionCount?: number;
}

export class CreateCatalogueItemDto {
  @ApiProperty({ example: 'WAEC' })
  @Transform(normalizedCode)
  @IsString()
  @MinLength(2)
  @MaxLength(50)
  @Matches(/^[A-Z0-9][A-Z0-9_./]*$/, { message: 'code contains unsupported characters' })
  code!: string;

  @ApiProperty({ example: 'West African Senior School Certificate Examination' })
  @Transform(normalizedText)
  @IsString()
  @MinLength(2)
  @MaxLength(150)
  name!: string;

  @ApiPropertyOptional({ maxLength: 1000 })
  @Transform(optionalDescription)
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  description?: string;

  @ApiPropertyOptional({ default: true })
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

export class CreateExaminationDto extends CreateCatalogueItemDto {}
export class CreateSubjectDto extends CreateCatalogueItemDto {}
export class UpdateExaminationDto extends PartialType(OmitType(CreateExaminationDto, ['isActive'] as const)) {}
export class UpdateSubjectDto extends PartialType(OmitType(CreateSubjectDto, ['isActive'] as const)) {}

export enum CatalogueSortField {
  NAME = 'name',
  CODE = 'code',
  CREATED_AT = 'createdAt',
}

export enum SortDirection {
  ASC = 'asc',
  DESC = 'desc',
}

export class CatalogueListQueryDto {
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

  @ApiPropertyOptional({ description: 'Searches code, name, and description.' })
  @Transform(normalizedText)
  @IsOptional()
  @IsString()
  @MaxLength(100)
  search?: string;

  @ApiPropertyOptional({ enum: ['true', 'false'] })
  @Transform(({ value }) => (value === 'true' ? true : value === 'false' ? false : value))
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;

  @ApiPropertyOptional({ enum: CatalogueSortField, default: CatalogueSortField.NAME })
  @IsOptional()
  @IsEnum(CatalogueSortField)
  sortBy: CatalogueSortField = CatalogueSortField.NAME;

  @ApiPropertyOptional({ enum: SortDirection, default: SortDirection.ASC })
  @IsOptional()
  @IsEnum(SortDirection)
  sortDirection: SortDirection = SortDirection.ASC;
}

export class CreateMappingDto {
  @ApiProperty({ example: 'cm0subject00000000000001' })
  @IsString()
  @Matches(/^c[a-z0-9]{20,31}$/, { message: 'subjectId must be a valid identifier' })
  subjectId!: string;

  @ApiPropertyOptional({ minimum: 1, maximum: 100, default: 10 })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  defaultQuestionCount = 10;

  @ApiPropertyOptional({ minimum: 1, maximum: 100, default: 1 })
  @Type(() => Number)
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(100)
  minimumQuestionCount?: number = 1;

  @ApiPropertyOptional({ minimum: 1, maximum: 100, default: 100 })
  @Type(() => Number)
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(100)
  maximumQuestionCount?: number = 100;

  @ApiPropertyOptional({ minimum: 1, maximum: 3600, default: 60 })
  @Type(() => Number)
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(3600)
  secondsPerQuestion?: number = 60;

  @ApiPropertyOptional({ minimum: 1, maximum: 1440, nullable: true })
  @Type(() => Number)
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(1440)
  durationMinutes?: number | null;

  @ApiPropertyOptional({ default: true })
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

export class UpdateMappingDto extends PartialType(OmitType(CreateMappingDto, ['subjectId'] as const)) {}

export class CreateTopicDto {
  @ApiProperty({ example: 'Algebra' })
  @Transform(normalizedText)
  @IsString()
  @MinLength(2)
  @MaxLength(150)
  name!: string;

  @ApiPropertyOptional({ maxLength: 1000 })
  @Transform(optionalDescription)
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  description?: string;

  @ApiPropertyOptional({ default: true })
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

export class UpdateTopicDto extends PartialType(OmitType(CreateTopicDto, ['isActive'] as const)) {}
