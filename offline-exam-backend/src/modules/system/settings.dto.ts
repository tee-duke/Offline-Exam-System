import { ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsBoolean, IsInt, IsOptional, IsString, Matches, Max, MaxLength, Min, MinLength } from 'class-validator';

export class UpdateSettingsDto {
  @ApiPropertyOptional({ minLength: 2, maxLength: 120 })
  @IsOptional() @IsString() @MinLength(2) @MaxLength(120)
  schoolName?: string;

  @ApiPropertyOptional({ minLength: 2, maxLength: 120 })
  @IsOptional() @IsString() @MinLength(2) @MaxLength(120)
  serverDisplayName?: string;

  @ApiPropertyOptional({ deprecated: true, description: 'Compatibility alias for serverDisplayName.' })
  @IsOptional() @IsString() @MinLength(2) @MaxLength(120)
  localServerDisplayName?: string;

  @ApiPropertyOptional({ minimum: 1, maximum: 100 })
  @Type(() => Number) @IsOptional() @IsInt() @Min(1) @Max(100)
  defaultQuizQuestionCount?: number;

  @ApiPropertyOptional()
  @IsOptional() @IsBoolean()
  showCorrectionsAfterSubmission?: boolean;

  @ApiPropertyOptional()
  @IsOptional() @IsBoolean()
  backupScheduleEnabled?: boolean;

  @ApiPropertyOptional({ example: '02:00' })
  @IsOptional() @IsString() @Matches(/^([01]\d|2[0-3]):[0-5]\d$/)
  backupTime?: string;
}

