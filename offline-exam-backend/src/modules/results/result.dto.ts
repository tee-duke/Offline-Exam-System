import { ApiProperty, ApiPropertyOptional, PickType } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsEnum,
  IsISO8601,
  IsInt,
  IsOptional,
  IsString,
  Matches,
  Max,
  Min,
} from 'class-validator';

const cuidPattern = /^c[a-z0-9]{20,31}$/;

export class ResultIdParamDto {
  @ApiProperty()
  @IsString()
  @Matches(cuidPattern, { message: 'id must be a valid result identifier' })
  id!: string;
}

export enum ResultSortField {
  CREATED_AT = 'createdAt',
  PERCENTAGE = 'percentage',
  SCORE = 'score',
}

export enum SortDirection {
  ASC = 'asc',
  DESC = 'desc',
}

export class ResultListQueryDto {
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

  @ApiPropertyOptional()
  @IsOptional()
  @Matches(cuidPattern, { message: 'studentId must be a valid identifier' })
  studentId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @Matches(cuidPattern, { message: 'examinationId must be a valid identifier' })
  examinationId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @Matches(cuidPattern, { message: 'subjectId must be a valid identifier' })
  subjectId?: string;

  @ApiPropertyOptional({ description: 'Inclusive ISO-8601 lower bound.' })
  @IsOptional()
  @IsISO8601({ strict: true })
  from?: string;

  @ApiPropertyOptional({ description: 'Inclusive ISO-8601 upper bound.' })
  @IsOptional()
  @IsISO8601({ strict: true })
  to?: string;

  @ApiPropertyOptional({ enum: ResultSortField, default: ResultSortField.CREATED_AT })
  @IsOptional()
  @IsEnum(ResultSortField)
  sortBy: ResultSortField = ResultSortField.CREATED_AT;

  @ApiPropertyOptional({ enum: SortDirection, default: SortDirection.DESC })
  @IsOptional()
  @IsEnum(SortDirection)
  sortDirection: SortDirection = SortDirection.DESC;
}

export class ResultExportQueryDto extends PickType(ResultListQueryDto, [
  'studentId',
  'examinationId',
  'subjectId',
  'from',
  'to',
] as const) {}
