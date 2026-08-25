import { Body, Controller, Get, Param, Patch, Post, Query, Res } from '@nestjs/common';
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
import type { Response } from 'express';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import { CreateQuestionDto, QuestionIdParamDto, QuestionListQueryDto, UpdateQuestionDto } from './question.dto';
import { QuestionService } from './question.service';

function paginationHeaders(response: Response, value: { page: number; pageSize: number; total: number; totalPages: number }) {
  response.setHeader('X-Page', String(value.page));
  response.setHeader('X-Page-Size', String(value.pageSize));
  response.setHeader('X-Total-Count', String(value.total));
  response.setHeader('X-Total-Pages', String(value.totalPages));
}

@ApiTags('Questions')
@ApiCookieAuth()
@ApiUnauthorizedResponse({ description: 'A valid administrator authentication cookie is required.' })
@ApiForbiddenResponse({ description: 'Administrator access is required.' })
@ApiBadRequestResponse({ description: 'Question, option, catalogue, or query validation failed.' })
@Roles('ADMIN')
@Controller('questions')
export class QuestionController {
  constructor(private readonly questions: QuestionService) {}

  @ApiOperation({ summary: 'Create a complete draft or published question manually' })
  @ApiCreatedResponse({ description: 'Returns the question with normalized options and administrator-only answer flags.' })
  @ApiConflictResponse({ description: 'Duplicate question or duplicate option text.' })
  @Post()
  create(@Body() dto: CreateQuestionDto, @CurrentUser('sub') adminId: string) {
    return this.questions.create(dto, adminId);
  }

  @ApiOperation({ summary: 'Search, filter, sort, and paginate questions' })
  @ApiOkResponse({ description: 'Array of administrator question records; aggregate count is in pagination headers.' })
  @Get()
  async list(
    @Query() query: QuestionListQueryDto,
    @Res({ passthrough: true }) response: Response,
  ) {
    const result = await this.questions.list(query);
    paginationHeaders(response, result.pagination);
    return result.items;
  }

  @ApiOperation({ summary: 'Get one question with administrator-only correct-answer data' })
  @ApiNotFoundResponse({ description: 'Question not found.' })
  @Get(':id')
  get(@Param() params: QuestionIdParamDto) {
    return this.questions.get(params.id);
  }

  @ApiOperation({ summary: 'Edit question fields and transactionally replace options when supplied' })
  @ApiConflictResponse({ description: 'Duplicate question or option text.' })
  @Patch(':id')
  update(
    @Param() params: QuestionIdParamDto,
    @Body() dto: UpdateQuestionDto,
    @CurrentUser('sub') adminId: string,
  ) {
    return this.questions.update(params.id, dto, adminId);
  }

  @ApiOperation({ summary: 'Archive a question so it cannot be selected for new attempts' })
  @Patch(':id/archive')
  archive(@Param() params: QuestionIdParamDto, @CurrentUser('sub') adminId: string) {
    return this.questions.archive(params.id, adminId);
  }

  @ApiOperation({ summary: 'Publish a complete draft question' })
  @ApiConflictResponse({ description: 'Archived questions cannot be published directly.' })
  @Patch(':id/publish')
  publish(@Param() params: QuestionIdParamDto, @CurrentUser('sub') adminId: string) {
    return this.questions.publish(params.id, adminId);
  }
}
