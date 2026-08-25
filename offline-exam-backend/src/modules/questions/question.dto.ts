import { Difficulty, QuestionStatus } from '@prisma/client';
import { ApiProperty, ApiPropertyOptional, OmitType, PartialType } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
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
  ValidateNested,
} from 'class-validator';
import { normalizeQuestionText } from './question.utils';

const cuidPattern = /^c[a-z0-9]{20,31}$/;
const normalizedText = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? normalizeQuestionText(value) : value;
const nullableText = ({ value }: { value: unknown }) => {
  if (value === null) return null;
  if (typeof value !== 'string') return value;
  const normalized = normalizeQuestionText(value);
  return normalized || null;
};

export class QuestionIdParamDto {
  @ApiProperty({ example: 'cm0question00000000000001' })
  @IsString()
  @Matches(cuidPattern, { message: 'id must be a valid question identifier' })
  id!: string;
}

export class QuestionOptionDto {
  @ApiProperty({ example: '3' })
  @Transform(normalizedText)
  @IsString()
  @MinLength(1)
  @MaxLength(1000)
  optionText!: string;

  @ApiProperty({ example: false })
  @IsBoolean()
  isCorrect!: boolean;

  @ApiPropertyOptional({ description: 'Accepted for compatibility; normalized from array order.' })
  @IsOptional()
  @IsString()
  @MaxLength(10)
  label?: string;

  @ApiPropertyOptional({ description: 'Accepted for compatibility; normalized from array order.' })
  @Type(() => Number)
  @IsOptional()
  @IsInt()
  @Min(1)
  position?: number;
}

export class CreateQuestionDto {
  @ApiProperty()
  @IsString()
  @Matches(cuidPattern, { message: 'examinationId must be a valid identifier' })
  examinationId!: string;

  @ApiProperty()
  @IsString()
  @Matches(cuidPattern, { message: 'subjectId must be a valid identifier' })
  subjectId!: string;

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @IsString()
  @Matches(cuidPattern, { message: 'topicId must be a valid identifier' })
  topicId?: string | null;

  @ApiProperty({ minLength: 5, maxLength: 2000 })
  @Transform(normalizedText)
  @IsString()
  @MinLength(5)
  @MaxLength(2000)
  questionText!: string;

  @ApiProperty({ type: [QuestionOptionDto], minItems: 2, maxItems: 10 })
  @IsArray()
  @ArrayMinSize(2)
  @ArrayMaxSize(10)
  @ValidateNested({ each: true })
  @Type(() => QuestionOptionDto)
  options!: QuestionOptionDto[];

  @ApiPropertyOptional({ nullable: true, maxLength: 4000 })
  @Transform(nullableText)
  @IsOptional()
  @IsString()
  @MaxLength(4000)
  explanation?: string | null;

  @ApiPropertyOptional({ nullable: true, minimum: 1900, maximum: new Date().getFullYear() + 1 })
  @Type(() => Number)
  @IsOptional()
  @IsInt()
  @Min(1900)
  @Max(new Date().getFullYear() + 1)
  year?: number | null;

  @ApiPropertyOptional({ enum: Difficulty, default: Difficulty.MEDIUM })
  @IsOptional()
  @IsEnum(Difficulty)
  difficulty?: Difficulty;

  @ApiPropertyOptional({ enum: [QuestionStatus.DRAFT, QuestionStatus.PUBLISHED], default: QuestionStatus.DRAFT })
  @IsOptional()
  @IsIn([QuestionStatus.DRAFT, QuestionStatus.PUBLISHED])
  status?: Exclude<QuestionStatus, 'ARCHIVED'>;

  @ApiPropertyOptional({ nullable: true, maxLength: 250 })
  @Transform(nullableText)
  @IsOptional()
  @IsString()
  @MaxLength(250)
  source?: string | null;
}

export class UpdateQuestionDto extends PartialType(OmitType(CreateQuestionDto, ['status'] as const)) {}

export enum QuestionSortField {
  UPDATED_AT = 'updatedAt',
  CREATED_AT = 'createdAt',
  QUESTION_TEXT = 'questionText',
  YEAR = 'year',
}

export enum SortDirection {
  ASC = 'asc',
  DESC = 'desc',
}

export class QuestionListQueryDto {
  @ApiPropertyOptional({ default: 1, minimum: 1 })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page = 1;

  @ApiPropertyOptional({ default: 25, minimum: 1, maximum: 100 })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  pageSize = 25;

  @ApiPropertyOptional()
  @Transform(normalizedText)
  @IsOptional()
  @IsString()
  @MaxLength(200)
  search?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @Matches(cuidPattern, { message: 'examinationId must be a valid identifier' })
  examinationId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @Matches(cuidPattern, { message: 'subjectId must be a valid identifier' })
  subjectId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @Matches(cuidPattern, { message: 'topicId must be a valid identifier' })
  topicId?: string;

  @ApiPropertyOptional({ enum: Difficulty })
  @IsOptional()
  @IsEnum(Difficulty)
  difficulty?: Difficulty;

  @ApiPropertyOptional({ enum: QuestionStatus })
  @IsOptional()
  @IsEnum(QuestionStatus)
  status?: QuestionStatus;

  @ApiPropertyOptional({ minimum: 1900, maximum: new Date().getFullYear() + 1 })
  @Type(() => Number)
  @IsOptional()
  @IsInt()
  @Min(1900)
  @Max(new Date().getFullYear() + 1)
  year?: number;

  @ApiPropertyOptional({ enum: QuestionSortField, default: QuestionSortField.UPDATED_AT })
  @IsOptional()
  @IsEnum(QuestionSortField)
  sortBy: QuestionSortField = QuestionSortField.UPDATED_AT;

  @ApiPropertyOptional({ enum: SortDirection, default: SortDirection.DESC })
  @IsOptional()
  @IsEnum(SortDirection)
  sortDirection: SortDirection = SortDirection.DESC;
}
