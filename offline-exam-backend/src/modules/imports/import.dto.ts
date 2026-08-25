import { ApiProperty } from '@nestjs/swagger';
import { IsString, Matches } from 'class-validator';

export class ConfirmQuestionImportDto {
  @ApiProperty({ description: 'One-time token returned by the preview endpoint.' })
  @IsString()
  @Matches(/^[a-f0-9]{64}$/i, { message: 'token must be a valid import token' })
  token!: string;
}

