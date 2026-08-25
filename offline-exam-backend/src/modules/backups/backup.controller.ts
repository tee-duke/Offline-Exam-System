import { Body, Controller, Get, Param, Post, Query, Res } from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBody,
  ApiConflictResponse,
  ApiCookieAuth,
  ApiCreatedResponse,
  ApiForbiddenResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiProduces,
  ApiServiceUnavailableResponse,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { BackupType } from '@prisma/client';
import type { Response } from 'express';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import { BackupIdParamDto, BackupListQueryDto, CreateBackupDto, RestoreBackupDto } from './backup.dto';
import { BackupService } from './backup.service';

function paginationHeaders(response: Response, value: { page: number; pageSize: number; total: number; totalPages: number }) {
  response.setHeader('X-Page', String(value.page));
  response.setHeader('X-Page-Size', String(value.pageSize));
  response.setHeader('X-Total-Count', String(value.total));
  response.setHeader('X-Total-Pages', String(value.totalPages));
}

@ApiTags('System Backups')
@ApiCookieAuth()
@ApiUnauthorizedResponse({ description: 'A valid authentication cookie is required.' })
@ApiForbiddenResponse({ description: 'Administrator access is required.' })
@Roles('ADMIN')
@Controller('system/backups')
export class BackupController {
  constructor(private readonly backups: BackupService) {}

  @ApiOperation({ summary: 'Create and verify a protected manual SQLite snapshot' })
  @ApiBody({ type: CreateBackupDto, required: false })
  @ApiCreatedResponse({ description: 'Safe backup metadata; no filesystem path is returned.' })
  @ApiConflictResponse({ description: 'Another backup or restore is running.' })
  @ApiServiceUnavailableResponse({ description: 'Checkpoint or disk-space requirements could not be met.' })
  @Post()
  create(@CurrentUser('sub') adminId: string, @Body() dto?: CreateBackupDto) {
    return this.backups.create(BackupType.MANUAL, adminId, dto?.reason);
  }

  @ApiOperation({ summary: 'List backup metadata with bounded pagination' })
  @ApiOkResponse({ description: 'Safe metadata array; pagination is returned in X-Page headers.' })
  @Get()
  async list(@Query() query: BackupListQueryDto, @Res({ passthrough: true }) response: Response) {
    const result = await this.backups.list(query);
    paginationHeaders(response, result.pagination);
    return result.items;
  }

  @ApiOperation({ summary: 'Download a metadata-referenced, checksum-verified SQLite backup' })
  @ApiProduces('application/vnd.sqlite3')
  @ApiNotFoundResponse({ description: 'Backup metadata or file was not found.' })
  @ApiBadRequestResponse({ description: 'Path, checksum, or SQLite integrity verification failed.' })
  @Get(':id/download')
  async download(@Param() params: BackupIdParamDto, @Res() response: Response) {
    const selected = await this.backups.pathFor(params.id);
    response.type('application/vnd.sqlite3').attachment(selected.backup.filename).sendFile(selected.path);
  }

  @ApiOperation({ summary: 'Restore a verified backup inside maintenance mode with automatic rollback protection' })
  @ApiOkResponse({ description: 'The selected backup was restored and a pre-restore backup was retained.' })
  @ApiBadRequestResponse({ description: 'Confirmation, checksum, integrity, restore, or recovery failed.' })
  @ApiConflictResponse({ description: 'Another backup or restore is running.' })
  @Post(':id/restore')
  restore(
    @Param() params: BackupIdParamDto,
    @Body() dto: RestoreBackupDto,
    @CurrentUser('sub') adminId: string,
  ) {
    return this.backups.restore(params.id, dto.confirmation, adminId);
  }
}
