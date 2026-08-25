import { Body, Controller, Get, Param, Patch, Post, Query, Res, UseGuards } from '@nestjs/common';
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
import { StudentOwnershipGuard } from '../../common/guards/student-ownership.guard';
import {
  CreateStudentDto,
  ResultPaginationQueryDto,
  StudentIdParamDto,
  StudentListQueryDto,
  UpdateStudentDto,
  UpdateStudentPinDto,
} from './student.dto';
import { StudentService } from './student.service';

function paginationHeaders(response: Response, pagination: { page: number; pageSize: number; total: number; totalPages: number }) {
  response.setHeader('X-Page', String(pagination.page));
  response.setHeader('X-Page-Size', String(pagination.pageSize));
  response.setHeader('X-Total-Count', String(pagination.total));
  response.setHeader('X-Total-Pages', String(pagination.totalPages));
}

@ApiTags('Students')
@ApiCookieAuth()
@ApiUnauthorizedResponse({ description: 'A valid authentication cookie is required.' })
@Controller('students')
export class StudentController {
  constructor(private readonly students: StudentService) {}

  @Roles('ADMIN')
  @ApiOperation({ summary: 'Create a student' })
  @ApiCreatedResponse({ description: 'Safe student profile; the optional PIN is Argon2-hashed.' })
  @ApiConflictResponse({ description: 'The normalized registration number already exists.' })
  @ApiBadRequestResponse({ description: 'The request body failed validation.' })
  @Post()
  create(@Body() dto: CreateStudentDto, @CurrentUser('sub') adminId: string) {
    return this.students.create(dto, adminId);
  }

  @Roles('ADMIN')
  @ApiOperation({ summary: 'List, search, filter, paginate, and sort students' })
  @ApiOkResponse({ description: 'Array of safe profiles. Pagination is returned in X-Page/X-Total-* headers.' })
  @ApiForbiddenResponse({ description: 'Administrator access is required.' })
  @Get()
  async list(@Query() query: StudentListQueryDto, @Res({ passthrough: true }) response: Response) {
    const result = await this.students.list(query);
    paginationHeaders(response, result.pagination);
    return result.items;
  }

  @UseGuards(StudentOwnershipGuard)
  @ApiOperation({ summary: 'Get a safe student profile' })
  @ApiOkResponse({ description: 'Administrators may read any profile; students may read only their own.' })
  @ApiForbiddenResponse({ description: 'A student requested another student’s profile.' })
  @ApiNotFoundResponse({ description: 'Student was not found.' })
  @Get(':id')
  get(@Param() params: StudentIdParamDto) {
    return this.students.get(params.id);
  }

  @Roles('ADMIN')
  @ApiOperation({ summary: 'Update student profile fields or set a non-empty PIN' })
  @ApiOkResponse({ description: 'Empty PIN input is ignored; use the explicit PIN route to remove a PIN.' })
  @ApiConflictResponse({ description: 'The normalized registration number already exists.' })
  @ApiNotFoundResponse({ description: 'Student was not found.' })
  @Patch(':id')
  update(
    @Param() params: StudentIdParamDto,
    @Body() dto: UpdateStudentDto,
    @CurrentUser('sub') adminId: string,
  ) {
    return this.students.update(params.id, dto, adminId);
  }

  @Roles('ADMIN')
  @ApiOperation({ summary: 'Explicitly set/change or remove a student PIN' })
  @ApiOkResponse({ description: 'SET hashes a 4–12 digit PIN; REMOVE clears the existing hash.' })
  @ApiNotFoundResponse({ description: 'Student was not found.' })
  @Patch(':id/pin')
  updatePin(
    @Param() params: StudentIdParamDto,
    @Body() dto: UpdateStudentPinDto,
    @CurrentUser('sub') adminId: string,
  ) {
    return this.students.updatePin(params.id, dto, adminId);
  }

  @Roles('ADMIN')
  @ApiOperation({ summary: 'Deactivate a student without deleting historical records' })
  @ApiOkResponse({ description: 'The student becomes inactive; attempts and results remain intact.' })
  @ApiNotFoundResponse({ description: 'Student was not found.' })
  @Patch(':id/deactivate')
  deactivate(@Param() params: StudentIdParamDto, @CurrentUser('sub') adminId: string) {
    return this.students.setActive(params.id, false, adminId);
  }

  @Roles('ADMIN')
  @ApiOperation({ summary: 'Reactivate a student' })
  @ApiOkResponse({ description: 'The student becomes active again.' })
  @ApiNotFoundResponse({ description: 'Student was not found.' })
  @Patch(':id/activate')
  activate(@Param() params: StudentIdParamDto, @CurrentUser('sub') adminId: string) {
    return this.students.setActive(params.id, true, adminId);
  }

  @UseGuards(StudentOwnershipGuard)
  @ApiOperation({ summary: 'List a student’s result history' })
  @ApiOkResponse({ description: 'Safe result/examination/subject summaries with pagination headers.' })
  @ApiForbiddenResponse({ description: 'A student requested another student’s results.' })
  @ApiNotFoundResponse({ description: 'Student was not found.' })
  @Get(':id/results')
  async results(
    @Param() params: StudentIdParamDto,
    @Query() query: ResultPaginationQueryDto,
    @Res({ passthrough: true }) response: Response,
  ) {
    const result = await this.students.results(params.id, query);
    paginationHeaders(response, result.pagination);
    return result.items;
  }
}
