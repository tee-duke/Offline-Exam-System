import { Body, Controller, Delete, Get, Param, Patch, Post, Query, Res } from '@nestjs/common';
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
import type { Principal } from '../auth/auth.types';
import {
  CatalogueIdParamDto,
  CatalogueListQueryDto,
  CreateExaminationDto,
  CreateMappingDto,
  CreateSubjectDto,
  CreateTopicDto,
  ExaminationIdParamDto,
  MappingAvailabilityQueryDto,
  MappingParamDto,
  SubjectIdParamDto,
  UpdateExaminationDto,
  UpdateMappingDto,
  UpdateSubjectDto,
  UpdateTopicDto,
} from './catalogue.dto';
import { CatalogueService } from './catalogue.service';

function setPaginationHeaders(response: Response, value: { page: number; pageSize: number; total: number; totalPages: number }) {
  response.setHeader('X-Page', String(value.page));
  response.setHeader('X-Page-Size', String(value.pageSize));
  response.setHeader('X-Total-Count', String(value.total));
  response.setHeader('X-Total-Pages', String(value.totalPages));
}

@ApiTags('Examinations')
@ApiCookieAuth()
@ApiUnauthorizedResponse({ description: 'A valid authentication cookie is required.' })
@ApiBadRequestResponse({ description: 'Identifiers, bodies, and query parameters are strictly validated.' })
@Controller('examinations')
export class ExaminationController {
  constructor(private readonly catalogue: CatalogueService) {}

  @Roles('ADMIN')
  @ApiOperation({ summary: 'Create an examination' })
  @ApiCreatedResponse({ description: 'The examination code is normalized before storage.' })
  @ApiConflictResponse({ description: 'The normalized examination code already exists.' })
  @Post()
  create(@Body() dto: CreateExaminationDto, @CurrentUser('sub') adminId: string) {
    return this.catalogue.createExamination(dto, adminId);
  }

  @ApiOperation({ summary: 'List examinations visible to the caller' })
  @ApiOkResponse({ description: 'Students receive active records only; pagination is returned in X-Page/X-Total-* headers.' })
  @Get()
  async list(@Query() query: CatalogueListQueryDto, @CurrentUser() principal: Principal, @Res({ passthrough: true }) response: Response) {
    const result = await this.catalogue.listExaminations(query, principal);
    setPaginationHeaders(response, result.pagination);
    return result.items;
  }

  @ApiOperation({ summary: 'Get an examination' })
  @ApiNotFoundResponse({ description: 'Not found, including an inactive examination requested by a student.' })
  @Get(':id')
  get(@Param() params: CatalogueIdParamDto, @CurrentUser() principal: Principal) {
    return this.catalogue.getExamination(params.id, principal);
  }

  @Roles('ADMIN')
  @ApiOperation({ summary: 'Update examination details' })
  @Patch(':id')
  update(@Param() params: CatalogueIdParamDto, @Body() dto: UpdateExaminationDto, @CurrentUser('sub') adminId: string) {
    return this.catalogue.updateExamination(params.id, dto, adminId);
  }

  @Roles('ADMIN')
  @ApiOperation({ summary: 'Deactivate an examination when no attempt is in progress' })
  @ApiConflictResponse({ description: 'An in-progress attempt depends on this examination.' })
  @Patch(':id/deactivate')
  deactivate(@Param() params: CatalogueIdParamDto, @CurrentUser('sub') adminId: string) {
    return this.catalogue.setExaminationActive(params.id, false, adminId);
  }

  @Roles('ADMIN')
  @ApiOperation({ summary: 'Activate an examination' })
  @Patch(':id/activate')
  activate(@Param() params: CatalogueIdParamDto, @CurrentUser('sub') adminId: string) {
    return this.catalogue.setExaminationActive(params.id, true, adminId);
  }

  @ApiOperation({ summary: 'List subject mappings visible to the caller' })
  @Get(':examId/subjects')
  async mappings(@Param() params: ExaminationIdParamDto, @Query() query: CatalogueListQueryDto, @CurrentUser() principal: Principal, @Res({ passthrough: true }) response: Response) {
    const result = await this.catalogue.listMappings(params.examId, query, principal);
    setPaginationHeaders(response, result.pagination);
    return result.items;
  }

  @ApiOperation({ summary: 'Get question availability for an examination-subject mapping' })
  @ApiOkResponse({ description: 'Mapping limits and published-question count without question content.' })
  @Get(':examId/subjects/:subjectId/availability')
  availability(@Param() params: MappingParamDto, @Query() query: MappingAvailabilityQueryDto) {
    return this.catalogue.mappingAvailability(params.examId, params.subjectId, query);
  }

  @Roles('ADMIN')
  @ApiOperation({ summary: 'Map a subject to an examination' })
  @ApiConflictResponse({ description: 'The mapping already exists.' })
  @Post(':examId/subjects')
  map(@Param() params: ExaminationIdParamDto, @Body() dto: CreateMappingDto, @CurrentUser('sub') adminId: string) {
    return this.catalogue.createMapping(params.examId, dto, adminId);
  }

  @Roles('ADMIN')
  @ApiOperation({ summary: 'Update an examination-subject mapping' })
  @Patch(':examId/subjects/:subjectId')
  updateMapping(@Param() params: MappingParamDto, @Body() dto: UpdateMappingDto, @CurrentUser('sub') adminId: string) {
    return this.catalogue.updateMapping(params.examId, params.subjectId, dto, adminId);
  }

  @Roles('ADMIN')
  @ApiOperation({ summary: 'Remove a mapping, or deactivate it when history depends on it' })
  @ApiConflictResponse({ description: 'An in-progress attempt depends on the mapping.' })
  @Delete(':examId/subjects/:subjectId')
  removeMapping(@Param() params: MappingParamDto, @CurrentUser('sub') adminId: string) {
    return this.catalogue.removeMapping(params.examId, params.subjectId, adminId);
  }
}

@ApiTags('Subjects')
@ApiCookieAuth()
@ApiUnauthorizedResponse({ description: 'A valid authentication cookie is required.' })
@ApiBadRequestResponse({ description: 'Identifiers, bodies, and query parameters are strictly validated.' })
@Controller('subjects')
export class SubjectController {
  constructor(private readonly catalogue: CatalogueService) {}

  @Roles('ADMIN')
  @ApiOperation({ summary: 'Create a subject' })
  @ApiCreatedResponse({ description: 'The subject code is normalized before storage.' })
  @ApiConflictResponse({ description: 'The normalized subject code already exists.' })
  @Post()
  create(@Body() dto: CreateSubjectDto, @CurrentUser('sub') adminId: string) {
    return this.catalogue.createSubject(dto, adminId);
  }

  @ApiOperation({ summary: 'List subjects visible to the caller' })
  @ApiOkResponse({ description: 'Students receive active records only; pagination is returned in response headers.' })
  @Get()
  async list(@Query() query: CatalogueListQueryDto, @CurrentUser() principal: Principal, @Res({ passthrough: true }) response: Response) {
    const result = await this.catalogue.listSubjects(query, principal);
    setPaginationHeaders(response, result.pagination);
    return result.items;
  }

  @ApiOperation({ summary: 'Get a subject' })
  @ApiNotFoundResponse({ description: 'Not found, including an inactive subject requested by a student.' })
  @Get(':id')
  get(@Param() params: CatalogueIdParamDto, @CurrentUser() principal: Principal) {
    return this.catalogue.getSubject(params.id, principal);
  }

  @Roles('ADMIN')
  @ApiOperation({ summary: 'Update subject details' })
  @Patch(':id')
  update(@Param() params: CatalogueIdParamDto, @Body() dto: UpdateSubjectDto, @CurrentUser('sub') adminId: string) {
    return this.catalogue.updateSubject(params.id, dto, adminId);
  }

  @Roles('ADMIN')
  @ApiOperation({ summary: 'Deactivate a subject when no attempt is in progress' })
  @ApiConflictResponse({ description: 'An in-progress attempt depends on this subject.' })
  @Patch(':id/deactivate')
  deactivate(@Param() params: CatalogueIdParamDto, @CurrentUser('sub') adminId: string) {
    return this.catalogue.setSubjectActive(params.id, false, adminId);
  }

  @Roles('ADMIN')
  @ApiOperation({ summary: 'Activate a subject' })
  @Patch(':id/activate')
  activate(@Param() params: CatalogueIdParamDto, @CurrentUser('sub') adminId: string) {
    return this.catalogue.setSubjectActive(params.id, true, adminId);
  }

  @Roles('ADMIN')
  @ApiOperation({ summary: 'Create a topic belonging to this subject' })
  @ApiConflictResponse({ description: 'The topic name already exists for this subject.' })
  @Post(':subjectId/topics')
  createTopic(@Param() params: SubjectIdParamDto, @Body() dto: CreateTopicDto, @CurrentUser('sub') adminId: string) {
    return this.catalogue.createTopic(params.subjectId, dto, adminId);
  }

  @ApiOperation({ summary: 'List topics for a subject; students receive active records only' })
  @Get(':subjectId/topics')
  async topics(@Param() params: SubjectIdParamDto, @Query() query: CatalogueListQueryDto, @CurrentUser() principal: Principal, @Res({ passthrough: true }) response: Response) {
    const result = await this.catalogue.listTopics(params.subjectId, query, principal);
    setPaginationHeaders(response, result.pagination);
    return result.items;
  }
}

@ApiTags('Topics')
@ApiCookieAuth()
@ApiUnauthorizedResponse({ description: 'A valid authentication cookie is required.' })
@ApiForbiddenResponse({ description: 'Administrator access is required.' })
@ApiBadRequestResponse({ description: 'Identifiers and bodies are strictly validated.' })
@Roles('ADMIN')
@Controller('topics')
export class TopicController {
  constructor(private readonly catalogue: CatalogueService) {}

  @ApiOperation({ summary: 'Update a topic without moving it to another subject' })
  @ApiConflictResponse({ description: 'The topic name already exists for its subject.' })
  @Patch(':id')
  update(@Param() params: CatalogueIdParamDto, @Body() dto: UpdateTopicDto, @CurrentUser('sub') adminId: string) {
    return this.catalogue.updateTopic(params.id, dto, adminId);
  }

  @ApiOperation({ summary: 'Deactivate a topic' })
  @Patch(':id/deactivate')
  deactivate(@Param() params: CatalogueIdParamDto, @CurrentUser('sub') adminId: string) {
    return this.catalogue.setTopicActive(params.id, false, adminId);
  }

  @ApiOperation({ summary: 'Activate a topic' })
  @Patch(':id/activate')
  activate(@Param() params: CatalogueIdParamDto, @CurrentUser('sub') adminId: string) {
    return this.catalogue.setTopicActive(params.id, true, adminId);
  }
}
