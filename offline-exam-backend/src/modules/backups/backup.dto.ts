import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { Equals, IsInt, IsOptional, IsString, Matches, Max, MaxLength, Min } from 'class-validator';

const cuidPattern = /^c[a-z0-9]{20,31}$/;

export class BackupIdParamDto {
  @ApiProperty()
  @IsString()
  @Matches(cuidPattern, { message: 'id must be a valid backup identifier' })
  id!: string;
}

export class CreateBackupDto {
  @ApiPropertyOptional({ maxLength: 500 })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  reason?: string;
}

export class BackupListQueryDto {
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
}

export class RestoreBackupDto {
  @ApiProperty({ example: 'RESTORE' })
  @IsString()
  @Equals('RESTORE', { message: 'confirmation must equal RESTORE' })
  confirmation!: string;
}

