import { Controller, Get, Patch, Body } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  ApiBadRequestResponse,
  ApiCookieAuth,
  ApiForbiddenResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { constants } from 'fs';
import { access, mkdir } from 'fs/promises';
import { networkInterfaces, type NetworkInterfaceInfo } from 'os';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { Public } from '../../common/decorators/public.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import { MaintenanceService } from '../../common/maintenance';
import { PrismaService } from '../../database/prisma.service';
import { BackupService } from '../backups/backup.service';
import { UpdateSettingsDto } from './settings.dto';
import { SettingsService } from './settings.service';

export { DEFAULT_SETTINGS } from './settings.service';

type Interfaces = NodeJS.Dict<NetworkInterfaceInfo[]>;

export function usableLanAddresses(interfaces: Interfaces, port: number) {
  const addresses = Object.values(interfaces)
    .flatMap((entries) => entries ?? [])
    .filter((entry) => entry.family === 'IPv4' && !entry.internal)
    .map((entry) => entry.address)
    .filter((address) => address !== '0.0.0.0' && !address.startsWith('127.') && !address.startsWith('169.254.'));
  return [...new Set(addresses)].sort().map((address) => ({ address, url: `http://${address}:${port}` }));
}

@ApiTags('System')
@Controller('system')
export class SystemController {
  constructor(
    private readonly db: PrismaService,
    private readonly maintenance: MaintenanceService,
    private readonly config: ConfigService,
    private readonly settingsService: SettingsService,
    private readonly backups: BackupService,
  ) {}

  @Public()
  @ApiOperation({ summary: 'Get safe public school branding settings' })
  @ApiOkResponse({ description: 'School and server display names only.' })
  @Get('public-settings')
  async publicSettings() {
    return this.settingsService.publicSettings(await this.settingsService.get());
  }

  @Public()
  @ApiOperation({ summary: 'Get safe application, storage, database, maintenance, and backup-scheduler health' })
  @ApiOkResponse({ description: 'Safe health diagnostics without hostnames, paths, credentials, or adapter details.' })
  @Get('health')
  async health() {
    let dataDirectoryWritable = true;
    let database: 'ok' | 'unavailable' = 'ok';
    const dataDirectory = this.config.getOrThrow<string>('DATA_DIRECTORY');
    try {
      await mkdir(dataDirectory, { recursive: true });
      await access(dataDirectory, constants.W_OK);
    } catch {
      dataDirectoryWritable = false;
    }
    try {
      await this.db.$queryRawUnsafe('SELECT 1');
    } catch {
      database = 'unavailable';
    }
    const backupScheduler = await this.backups.schedulerStatus().catch(() => ({
      enabled: false,
      time: null,
      timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'local',
      lastSuccessfulBackupAt: null,
      operationInProgress: false,
      status: 'unavailable',
    }));
    const maintenanceMode = this.maintenance.isActive();
    return {
      status: dataDirectoryWritable && database === 'ok' && !maintenanceMode ? 'ok' : 'degraded',
      version: this.config.getOrThrow<string>('APP_VERSION'),
      uptimeSeconds: Math.floor(process.uptime()),
      database,
      dataDirectoryWritable,
      maintenanceMode,
      currentTime: new Date().toISOString(),
      backupScheduler,
    };
  }

  @ApiCookieAuth()
  @ApiUnauthorizedResponse({ description: 'A valid administrator authentication cookie is required.' })
  @ApiForbiddenResponse({ description: 'Administrator access is required.' })
  @Roles('ADMIN')
  @ApiOperation({ summary: 'Get usable non-loopback IPv4 LAN access URLs' })
  @ApiOkResponse({ description: 'A safe array; empty when no usable LAN address is available.' })
  @Get('network')
  network() {
    return usableLanAddresses(networkInterfaces(), this.config.getOrThrow<number>('PORT'));
  }

  @ApiCookieAuth()
  @ApiUnauthorizedResponse({ description: 'A valid administrator authentication cookie is required.' })
  @ApiForbiddenResponse({ description: 'Administrator access is required.' })
  @Roles('ADMIN')
  @ApiOperation({ summary: 'Get typed system settings' })
  @ApiOkResponse({ description: 'Numbers and booleans are returned as their actual JSON types.' })
  @Get('settings')
  settings() {
    return this.settingsService.get();
  }

  @ApiCookieAuth()
  @ApiUnauthorizedResponse({ description: 'A valid administrator authentication cookie is required.' })
  @ApiForbiddenResponse({ description: 'Administrator access is required.' })
  @Roles('ADMIN')
  @ApiOperation({ summary: 'Partially update typed non-secret system settings' })
  @ApiOkResponse({ description: 'Updated typed settings.' })
  @ApiBadRequestResponse({ description: 'A value is invalid, conflicting, or no setting was supplied.' })
  @Patch('settings')
  update(@Body() dto: UpdateSettingsDto, @CurrentUser('sub') adminId: string) {
    return this.settingsService.update(dto, adminId);
  }
}
