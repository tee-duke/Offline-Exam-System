import { Body, Controller, Get, Param, Post, Put } from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiConflictResponse,
  ApiCookieAuth,
  ApiCreatedResponse,
  ApiForbiddenResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import type { Principal } from '../auth/auth.types';
import { AttemptAnswerParamDto, AttemptIdParamDto, CreateAttemptDto, SaveAnswerDto } from './attempt.dto';
import { AttemptsService } from './attempt.service';

@ApiTags('Attempts')
@ApiCookieAuth()
@ApiUnauthorizedResponse({ description: 'A valid authentication cookie is required.' })
@Controller('attempts')
export class AttemptsController {
  constructor(private readonly attempts: AttemptsService) {}

  @Roles('STUDENT')
  @ApiOperation({ summary: 'Create an attempt from a random published-question selection' })
  @ApiCreatedResponse({ description: 'Safe, stably ordered question snapshots without answer keys.' })
  @ApiBadRequestResponse({ description: 'Invalid catalogue selection or insufficient published questions.' })
  @ApiConflictResponse({ description: 'An active attempt already exists for the selection.' })
  @ApiForbiddenResponse({ description: 'Only an authenticated active student may create an attempt.' })
  @Post()
  create(@Body() dto: CreateAttemptDto, @CurrentUser('sub') studentId: string) {
    return this.attempts.create(studentId, dto);
  }

  @Roles('STUDENT')
  @ApiOperation({ summary: 'Recover an owned attempt, finalizing it when its server deadline has passed' })
  @ApiOkResponse({ description: 'Safe snapshots, saved answers, server time, deadline, status, and result summary when finalized.' })
  @ApiNotFoundResponse({ description: 'Attempt not found.' })
  @ApiForbiddenResponse({ description: 'The student does not own the attempt.' })
  @Get(':id')
  get(@Param() params: AttemptIdParamDto, @CurrentUser() principal: Principal) {
    return this.attempts.get(params.id, principal);
  }

  @Roles('STUDENT')
  @ApiOperation({ summary: 'Idempotently create or replace an answer for an assigned question' })
  @ApiOkResponse({ description: 'Returns the confirmed option ID and server save timestamp.' })
  @ApiConflictResponse({ description: 'The attempt expired and was auto-submitted, or is otherwise no longer in progress.' })
  @ApiBadRequestResponse({ description: 'Question or option does not belong to the attempt snapshot.' })
  @Put(':attemptId/answers/:questionId')
  save(
    @Param() params: AttemptAnswerParamDto,
    @Body() dto: SaveAnswerDto,
    @CurrentUser() principal: Principal,
  ) {
    return this.attempts.save(params.attemptId, params.questionId, dto.selectedOptionId, principal);
  }

  @Roles('STUDENT')
  @ApiOperation({ summary: 'Submit and grade an owned attempt using the server deadline' })
  @ApiOkResponse({ description: 'Stable manual or automatic result payload; safe retries return the existing result.' })
  @ApiConflictResponse({ description: 'Attempt is not in progress or its snapshot is invalid.' })
  @ApiNotFoundResponse({ description: 'Attempt not found.' })
  @ApiForbiddenResponse({ description: 'The student does not own the attempt.' })
  @Post(':id/submit')
  submit(@Param() params: AttemptIdParamDto, @CurrentUser() principal: Principal) {
    return this.attempts.submit(params.id, principal);
  }

  @Roles('STUDENT')
  @ApiOperation({ summary: 'Read snapshot-based corrections after submission when enabled' })
  @ApiForbiddenResponse({ description: 'Attempt is unsubmitted, not owned, or corrections are disabled.' })
  @ApiNotFoundResponse({ description: 'Attempt not found.' })
  @Get(':id/corrections')
  corrections(@Param() params: AttemptIdParamDto, @CurrentUser() principal: Principal) {
    return this.attempts.corrections(params.id, principal);
  }
}
