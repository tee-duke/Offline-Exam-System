import { Controller, Get, Param, Query, Res } from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiCookieAuth,
  ApiForbiddenResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiProduces,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import type { Response } from 'express';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import type { Principal } from '../auth/auth.types';
import { ResultExportQueryDto, ResultIdParamDto, ResultListQueryDto } from './result.dto';
import { ResultService } from './result.service';

function paginationHeaders(response: Response, value: { page: number; pageSize: number; total: number; totalPages: number }) {
  response.setHeader('X-Page', String(value.page));
  response.setHeader('X-Page-Size', String(value.pageSize));
  response.setHeader('X-Total-Count', String(value.total));
  response.setHeader('X-Total-Pages', String(value.totalPages));
}

@ApiTags('Results')
@ApiCookieAuth()
@ApiUnauthorizedResponse({ description: 'A valid authentication cookie is required.' })
@Controller('results')
export class ResultController {
  constructor(private readonly results: ResultService) {}

  @ApiOperation({ summary: 'List results visible to the caller with filters and pagination' })
  @ApiOkResponse({ description: 'Students receive only their own results; administrators may filter all results.' })
  @ApiBadRequestResponse({ description: 'Filters or date range are invalid.' })
  @Get()
  async list(
    @Query() query: ResultListQueryDto,
    @CurrentUser() principal: Principal,
    @Res({ passthrough: true }) response: Response,
  ) {
    const result = await this.results.list(query, principal);
    paginationHeaders(response, result.pagination);
    return result.items;
  }

  @Roles('ADMIN')
  @ApiOperation({ summary: 'Get real aggregate result statistics' })
  @Get('statistics')
  statistics() {
    return this.results.statistics();
  }

  @Roles('ADMIN')
  @ApiOperation({ summary: 'Export up to 10,000 filtered results as UTF-8 CSV' })
  @ApiProduces('text/csv')
  @ApiOkResponse({ description: 'UTF-8 CSV with a BOM, stable newest-first order, and spreadsheet-safe fields.' })
  @ApiBadRequestResponse({ description: 'Filters/date range are invalid or the result exceeds the safe export limit.' })
  @ApiForbiddenResponse({ description: 'Administrator access is required.' })
  @Get('export')
  async export(
    @Query() query: ResultExportQueryDto,
    @CurrentUser('sub') adminId: string,
    @Res() response: Response,
  ) {
    const csv = await this.results.export(query, adminId);
    response
      .setHeader('Content-Type', 'text/csv; charset=utf-8')
      .attachment(`offline-exam-results-${new Date().toISOString().slice(0, 10)}.csv`)
      .send(csv);
  }

  @ApiOperation({ summary: 'Get one result visible to the caller' })
  @ApiNotFoundResponse({ description: 'Result not found.' })
  @ApiForbiddenResponse({ description: 'A student requested another student’s result.' })
  @Get(':id')
  get(@Param() params: ResultIdParamDto, @CurrentUser() principal: Principal) {
    return this.results.get(params.id, principal);
  }
}
