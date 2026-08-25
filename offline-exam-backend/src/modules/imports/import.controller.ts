import { BadRequestException, Body, Controller, Get, Post, Res, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import {
  ApiBadRequestResponse,
  ApiBody,
  ApiConflictResponse,
  ApiConsumes,
  ApiCookieAuth,
  ApiForbiddenResponse,
  ApiOkResponse,
  ApiOperation,
  ApiPayloadTooLargeResponse,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import type { Response } from 'express';
import { csvEscape } from '../../common/utils/csv';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import { ConfirmQuestionImportDto } from './import.dto';
import { QUESTION_IMPORT_COLUMNS, QuestionImportService, type UploadedCsv } from './import.service';

const configuredLimitMb = Number(process.env.MAX_QUESTION_IMPORT_SIZE_MB ?? 10);
const interceptorLimit = Number.isFinite(configuredLimitMb) && configuredLimitMb > 0 ? configuredLimitMb * 1024 * 1024 : 10 * 1024 * 1024;

@ApiTags('Question Import')
@ApiCookieAuth()
@ApiUnauthorizedResponse({ description: 'A valid authentication cookie is required.' })
@ApiForbiddenResponse({ description: 'Administrator access is required.' })
@Roles('ADMIN')
@Controller('questions/import')
export class QuestionImportController {
  constructor(private readonly imports: QuestionImportService) {}

  @ApiOperation({ summary: 'Download the UTF-8 question import CSV template' })
  @ApiOkResponse({ description: 'CSV headers and sample WAEC, NECO, and JAMB questions.' })
  @Get('template')
  template(@Res() response: Response) {
    const samples = [
      ['WAEC', 'ENGLISH', 'Grammar', '2025', 'Paper 1', 'MEDIUM', 'SAMPLE WAEC: Choose the correctly punctuated sentence.', 'We arrived early.', 'We arrived early', '', '', 'A', 'The sentence requires a full stop.', 'PAST_QUESTION', 'WAEC', 'English Paper 1 sample', 'DRAFT'],
      ['NECO', 'BIOLOGY', '', '2025', 'Paper 1', 'EASY', 'SAMPLE NECO: Which organ pumps blood around the body?', 'Lung', 'Heart', 'Kidney', 'Liver', 'B', 'The heart pumps blood through the circulatory system.', 'PAST_QUESTION', 'NECO', 'Biology Paper 1 sample', 'DRAFT'],
      ['JAMB', 'USE_OF_ENGLISH', 'Grammar', '2025', '', 'MEDIUM', 'SAMPLE JAMB: Choose the word nearest in meaning to rapid.', 'Slow', 'Quick', 'Weak', 'Late', 'B', 'Quick is nearest in meaning to rapid.', 'PAST_QUESTION', 'JAMB', 'Use of English sample', 'DRAFT'],
    ];
    const csv = `\uFEFF${QUESTION_IMPORT_COLUMNS.map(csvEscape).join(',')}\r\n${samples.map((sample) => sample.map(csvEscape).join(',')).join('\r\n')}\r\n`;
    response.type('text/csv; charset=utf-8').attachment('waec-neco-jamb-question-import-template.csv').send(csv);
  }

  @ApiOperation({ summary: 'Validate a CSV upload and create a short-lived, administrator-bound preview session' })
  @ApiConsumes('multipart/form-data')
  @ApiBody({ schema: { type: 'object', required: ['file'], properties: { file: { type: 'string', format: 'binary', description: 'UTF-8 .csv file' } } } })
  @ApiOkResponse({ description: 'Row-by-row normalized preview. No questions are inserted.' })
  @ApiBadRequestResponse({ description: 'CSV type, encoding, columns, parsing, or row validation failed.' })
  @ApiPayloadTooLargeResponse({ description: 'Configured question import size limit exceeded.' })
  @UseInterceptors(FileInterceptor('file', { limits: { files: 1, fileSize: interceptorLimit } }))
  @Post('preview')
  preview(@UploadedFile() file: UploadedCsv | undefined, @CurrentUser('sub') adminId: string) {
    if (!file) throw new BadRequestException({ message: 'A CSV file is required in multipart field "file".', code: 'IMPORT_FILE_REQUIRED' });
    return this.imports.preview(file, adminId);
  }

  @ApiOperation({ summary: 'Confirm a preview session after a pre-import backup' })
  @ApiOkResponse({ description: 'Returns inserted, skipped, and failed counts.' })
  @ApiBadRequestResponse({ description: 'Session is invalid, expired, or stale validation failed.' })
  @ApiConflictResponse({ description: 'The one-time session has already been consumed.' })
  @Post('confirm')
  confirm(@Body() dto: ConfirmQuestionImportDto, @CurrentUser('sub') adminId: string) {
    return this.imports.confirm(dto.token, adminId);
  }
}
