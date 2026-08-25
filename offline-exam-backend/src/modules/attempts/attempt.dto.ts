import { ApiProperty } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsInt, IsString, Matches, Max, Min } from 'class-validator';

const cuidPattern = /^c[a-z0-9]{20,31}$/;

export class CreateAttemptDto {
  @ApiProperty()
  @IsString()
  @Matches(cuidPattern, { message: 'examinationId must be a valid identifier' })
  examinationId!: string;

  @ApiProperty()
  @IsString()
  @Matches(cuidPattern, { message: 'subjectId must be a valid identifier' })
  subjectId!: string;

  @ApiProperty({ minimum: 1, maximum: 100 })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  questionCount!: number;
}

export class AttemptIdParamDto {
  @ApiProperty()
  @IsString()
  @Matches(cuidPattern, { message: 'id must be a valid attempt identifier' })
  id!: string;
}

export class AttemptAnswerParamDto {
  @ApiProperty()
  @IsString()
  @Matches(cuidPattern, { message: 'attemptId must be a valid attempt identifier' })
  attemptId!: string;

  @ApiProperty()
  @IsString()
  @Matches(cuidPattern, { message: 'questionId must be a valid question identifier' })
  questionId!: string;
}

export class SaveAnswerDto {
  @ApiProperty({ description: 'ID of an option in the assigned question snapshot.' })
  @IsString()
  @Matches(cuidPattern, { message: 'selectedOptionId must be a valid option identifier' })
  selectedOptionId!: string;
}
