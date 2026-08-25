import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
  OnApplicationBootstrap,
  Optional,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { BackupIntegrityStatus, BackupType, Prisma, PrismaClient } from '@prisma/client';
import { createHash, randomUUID } from 'crypto';
import { constants } from 'fs';
import { access, copyFile, mkdir, open, readFile, rename, stat, statfs, unlink } from 'fs/promises';
import { basename, dirname, isAbsolute, relative, resolve } from 'path';
import { AuditService } from '../../common/audit.service';
import { MaintenanceService } from '../../common/maintenance';
import { PrismaService } from '../../database/prisma.service';
import { sqliteFilePath } from '../../database/sqlite-path';
import { BackupListQueryDto } from './backup.dto';
import { retentionDeletionIds } from './backup.retention';
import { SettingsService } from '../system/settings.service';

const ESSENTIAL_TABLES = ['Admin', 'Student', 'Examination', 'Subject', 'Question', 'Backup', 'AuditLog'];
const MIN_FREE_SPACE_BUFFER = 10 * 1024 * 1024;

type BackupRecord = Prisma.BackupGetPayload<{ include: { creator: { select: { id: true; username: true } } } }>;

@Injectable()
export class BackupService implements OnApplicationBootstrap {
  private readonly logger = new Logger(BackupService.name);
  private readonly directory: string;
  private operationActive = false;

  constructor(
    private readonly db: PrismaService,
    private readonly audit: AuditService,
    private readonly maintenance: MaintenanceService,
    private readonly config: ConfigService,
    @Optional() private readonly settings?: SettingsService,
  ) {
    this.directory = resolve(config.getOrThrow<string>('BACKUP_DIRECTORY'));
  }

  async onApplicationBootstrap() {
    await this.create(BackupType.STARTUP, undefined, 'Automatic startup backup').catch((error: unknown) => {
      this.logger.error({ event: 'startup_backup_failed', error: error instanceof Error ? error.message : 'unknown' });
    });
    setInterval(() => void this.scheduledTick().catch((error: unknown) => {
      this.logger.error({ event: 'daily_backup_failed', error: error instanceof Error ? error.message : 'unknown' });
    }), 60_000).unref();
  }

  private databasePath() {
    return sqliteFilePath(this.config.getOrThrow<string>('DATABASE_URL'));
  }

  private safeMetadata(item: BackupRecord) {
    return {
      id: item.id,
      type: item.type,
      kind: item.type,
      filename: item.filename,
      size: item.size,
      checksum: item.checksum,
      createdAt: item.createdAt,
      createdBy: item.createdById,
      creator: item.creator,
      reason: item.reason,
      integrityStatus: item.integrityStatus,
    };
  }

  private backupPath(filename: string) {
    if (!filename || basename(filename) !== filename) {
      throw new BadRequestException({ message: 'Backup metadata contains an invalid filename.', code: 'BACKUP_PATH_INVALID' });
    }
    const candidate = resolve(this.directory, filename);
    const offset = relative(this.directory, candidate);
    if (!offset || offset.startsWith('..') || isAbsolute(offset)) {
      throw new BadRequestException({ message: 'Backup path is outside the configured backup directory.', code: 'BACKUP_PATH_INVALID' });
    }
    return candidate;
  }

  private checksum(path: string) {
    return readFile(path).then((data) => createHash('sha256').update(data).digest('hex'));
  }

  private async ensureSpace(requiredBytes: number, directory = this.directory) {
    const space = await statfs(directory);
    const available = Number(space.bavail) * Number(space.bsize);
    if (!Number.isFinite(available) || available < requiredBytes + MIN_FREE_SPACE_BUFFER) {
      throw new ServiceUnavailableException({
        message: 'There is not enough free disk space to complete the backup operation.',
        code: 'BACKUP_INSUFFICIENT_SPACE',
      });
    }
  }

  private async verifyFile(path: string, essentialTables = false) {
    const client = new PrismaClient({ datasourceUrl: `file:${path}`, log: ['error'] });
    try {
      await client.$connect();
      const integrity = await client.$queryRawUnsafe<Array<{ integrity_check: string }>>('PRAGMA integrity_check');
      if (integrity.length !== 1 || integrity[0]?.integrity_check !== 'ok') return false;
      if (essentialTables) {
        const placeholders = ESSENTIAL_TABLES.map((name) => `'${name}'`).join(',');
        const tables = await client.$queryRawUnsafe<Array<{ name: string }>>(
          `SELECT name FROM sqlite_master WHERE type = 'table' AND name IN (${placeholders})`,
        );
        if (new Set(tables.map((table) => table.name)).size !== ESSENTIAL_TABLES.length) return false;
      }
      return true;
    } catch {
      return false;
    } finally {
      await client.$disconnect().catch(() => undefined);
    }
  }

  private async locked<T>(operation: () => Promise<T>) {
    if (this.operationActive) {
      throw new ConflictException({ message: 'Another backup or restore operation is already running.', code: 'BACKUP_OPERATION_IN_PROGRESS' });
    }
    this.operationActive = true;
    try {
      return await operation();
    } finally {
      this.operationActive = false;
    }
  }

  private normalizeType(type: BackupType | string) {
    if (!Object.values(BackupType).includes(type as BackupType)) {
      throw new BadRequestException({ message: 'Unsupported backup type.', code: 'BACKUP_TYPE_INVALID' });
    }
    return type as BackupType;
  }

  private async recordAudit(adminId: string | undefined, action: string, entityId: string | undefined, metadata: object) {
    if (adminId) return this.audit.record(adminId, action, 'Backup', entityId, metadata);
    return this.audit.recordSystem(action, 'Backup', entityId, metadata);
  }

  async create(type: BackupType | string = BackupType.MANUAL, adminId?: string, reason?: string) {
    return this.locked(() => this.createUnlocked(this.normalizeType(type), adminId, reason));
  }

  private async createUnlocked(type: BackupType, adminId?: string, reason?: string) {
    await mkdir(this.directory, { recursive: true });
    await access(this.directory, constants.R_OK | constants.W_OK);
    const sourceInfo = await stat(this.databasePath());
    await this.ensureSpace(Math.max(sourceInfo.size * 2, sourceInfo.size));
    const checkpoint = await this.db.$queryRawUnsafe<Array<{ busy: bigint | number }>>('PRAGMA wal_checkpoint(FULL)');
    if (Number(checkpoint[0]?.busy ?? 0) !== 0) {
      throw new ServiceUnavailableException({ message: 'SQLite could not complete the WAL checkpoint.', code: 'BACKUP_CHECKPOINT_BUSY' });
    }
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const filename = `offline-exam-${type.toLocaleLowerCase('en-US')}-${stamp}-${randomUUID().slice(0, 8)}.db`;
    const target = this.backupPath(filename);
    const sqlTarget = target.replace(/'/g, "''");
    try {
      await this.db.$executeRawUnsafe(`VACUUM INTO '${sqlTarget}'`);
      const integrity = await this.verifyFile(target, true);
      const info = await stat(target);
      const checksum = await this.checksum(target);
      const created = await this.db.backup.create({
        data: {
          type,
          filename,
          size: info.size,
          checksum,
          createdById: adminId,
          reason: reason?.trim() || null,
          integrityStatus: integrity ? BackupIntegrityStatus.VALID : BackupIntegrityStatus.INVALID,
          isProtected: type === BackupType.MANUAL || type === BackupType.PRE_RESTORE,
        },
        include: { creator: { select: { id: true, username: true } } },
      });
      await this.recordAudit(adminId, 'BACKUP_CREATE', created.id, { type, size: info.size, integrityStatus: created.integrityStatus, reason: created.reason });
      if (!integrity) throw new BadRequestException({ message: 'The created SQLite snapshot failed integrity verification.', code: 'BACKUP_INTEGRITY_FAILED' });
      await this.applyRetention();
      return this.safeMetadata(created);
    } catch (error) {
      const recorded = await this.db.backup.findUnique({ where: { filename: basename(target) }, select: { id: true } }).catch(() => null);
      if (!recorded) await unlink(target).catch(() => undefined);
      if ((error as NodeJS.ErrnoException).code === 'ENOSPC') {
        throw new ServiceUnavailableException({ message: 'There is not enough free disk space to create the backup.', code: 'BACKUP_INSUFFICIENT_SPACE' });
      }
      throw error;
    }
  }

  async list(query: BackupListQueryDto) {
    const [items, total] = await this.db.$transaction([
      this.db.backup.findMany({
        include: { creator: { select: { id: true, username: true } } },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
      }),
      this.db.backup.count(),
    ]);
    return {
      items: items.map((item) => this.safeMetadata(item)),
      pagination: { page: query.page, pageSize: query.pageSize, total, totalPages: Math.ceil(total / query.pageSize) },
    };
  }

  private async requireValid(id: string) {
    const backup = await this.db.backup.findUnique({
      where: { id },
      include: { creator: { select: { id: true, username: true } } },
    });
    if (!backup) throw new NotFoundException({ message: 'Backup not found.', code: 'BACKUP_NOT_FOUND' });
    const path = this.backupPath(backup.filename);
    try {
      await access(path, constants.R_OK);
      if (await this.checksum(path) !== backup.checksum || !(await this.verifyFile(path, true))) {
        await this.db.backup.update({ where: { id }, data: { integrityStatus: BackupIntegrityStatus.INVALID } });
        throw new BadRequestException({ message: 'Backup checksum or SQLite integrity verification failed.', code: 'BACKUP_INTEGRITY_FAILED' });
      }
    } catch (error) {
      if (error instanceof BadRequestException) throw error;
      throw new NotFoundException({ message: 'Backup file is unavailable.', code: 'BACKUP_FILE_NOT_FOUND' });
    }
    if (backup.integrityStatus !== BackupIntegrityStatus.VALID) {
      await this.db.backup.update({ where: { id }, data: { integrityStatus: BackupIntegrityStatus.VALID } });
    }
    return { backup: this.safeMetadata({ ...backup, integrityStatus: BackupIntegrityStatus.VALID }), path };
  }

  pathFor(id: string) {
    return this.requireValid(id);
  }

  private async deleteConsistently(item: { id: string; filename: string }) {
    const path = this.backupPath(item.filename);
    const staged = `${path}.deleting-${randomUUID()}`;
    try {
      await rename(path, staged);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    }
    try {
      await this.db.backup.delete({ where: { id: item.id } });
      await unlink(staged).catch((error: NodeJS.ErrnoException) => {
        if (error.code !== 'ENOENT') throw error;
      });
    } catch (error) {
      await rename(staged, path).catch(() => undefined);
      throw error;
    }
  }

  async applyRetention() {
    const items = await this.db.backup.findMany({
      select: { id: true, filename: true, type: true, createdAt: true, integrityStatus: true, isProtected: true },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    });
    const deletions = new Set(retentionDeletionIds(items));
    for (const item of items) if (deletions.has(item.id)) await this.deleteConsistently(item);
  }

  async scheduledTick(now = new Date()) {
    const scheduler = await this.schedulerStatus();
    if (!scheduler.enabled) return false;
    const configuredTime = scheduler.time;
    const localTime = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
    if (localTime !== configuredTime) return false;
    const start = new Date(now);
    start.setHours(0, 0, 0, 0);
    const end = new Date(start);
    end.setDate(end.getDate() + 1);
    const exists = await this.db.backup.findFirst({ where: { type: BackupType.DAILY, createdAt: { gte: start, lt: end } } });
    if (exists) return false;
    await this.create(BackupType.DAILY, undefined, `Scheduled local-time backup at ${configuredTime}`);
    return true;
  }

  async schedulerStatus() {
    let enabled: boolean;
    let time: string;
    if (this.settings) {
      const values = await this.settings.get();
      enabled = values.backupScheduleEnabled;
      time = values.backupTime;
    } else {
      const rows = await this.db.systemSetting.findMany({ where: { key: { in: ['backupScheduleEnabled', 'backupTime'] } } });
      const values = Object.fromEntries(rows.map((setting) => [setting.key, setting.value]));
      enabled = (values.backupScheduleEnabled ?? 'true') === 'true';
      time = values.backupTime ?? '02:00';
    }
    const last = await this.db.backup.findFirst({
      where: { type: BackupType.DAILY, integrityStatus: BackupIntegrityStatus.VALID },
      select: { createdAt: true },
      orderBy: { createdAt: 'desc' },
    });
    return {
      enabled,
      time,
      timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'local',
      lastSuccessfulBackupAt: last?.createdAt ?? null,
      operationInProgress: this.operationActive,
    };
  }

  private async replaceDatabase(source: string) {
    const database = this.databasePath();
    await mkdir(dirname(database), { recursive: true });
    const sourceInfo = await stat(source);
    await this.ensureSpace(sourceInfo.size, dirname(database));
    const staged = `${database}.restore-${randomUUID()}.tmp`;
    try {
      await copyFile(source, staged, constants.COPYFILE_EXCL);
      const handle = await open(staged, 'r');
      await handle.sync().finally(() => handle.close());
      await unlink(`${database}-wal`).catch(() => undefined);
      await unlink(`${database}-shm`).catch(() => undefined);
      await rename(staged, database);
    } finally {
      await unlink(staged).catch(() => undefined);
    }
  }

  private async verifyConnectedDatabase() {
    const integrity = await this.db.$queryRawUnsafe<Array<{ integrity_check: string }>>('PRAGMA integrity_check');
    if (integrity.length !== 1 || integrity[0]?.integrity_check !== 'ok') throw new Error('SQLite integrity check failed');
    const placeholders = ESSENTIAL_TABLES.map((name) => `'${name}'`).join(',');
    const tables = await this.db.$queryRawUnsafe<Array<{ name: string }>>(
      `SELECT name FROM sqlite_master WHERE type = 'table' AND name IN (${placeholders})`,
    );
    if (new Set(tables.map((table) => table.name)).size !== ESSENTIAL_TABLES.length) throw new Error('Essential database tables are missing');
  }

  private async auditRestore(adminId: string, action: string, backupId: string, metadata: object) {
    try {
      await this.audit.record(adminId, action, 'Backup', backupId, metadata);
    } catch {
      await this.audit.recordSystem(action, 'Backup', backupId, { ...metadata, requestedByAdminId: adminId });
    }
  }

  private async preserveMetadataAfterRestore(items: Array<ReturnType<BackupService['safeMetadata']>>) {
    for (const item of items) {
      const creatorExists = item.createdBy
        ? await this.db.admin.findUnique({ where: { id: item.createdBy }, select: { id: true } })
        : null;
      const data = {
        type: item.type,
        filename: item.filename,
        size: item.size,
        checksum: item.checksum,
        createdById: creatorExists?.id,
        reason: item.reason,
        integrityStatus: item.integrityStatus,
        isProtected: item.type === BackupType.MANUAL || item.type === BackupType.PRE_RESTORE,
        createdAt: item.createdAt,
      };
      await this.db.backup.upsert({ where: { id: item.id }, create: { id: item.id, ...data }, update: data });
    }
  }

  async restore(id: string, confirmation: string, adminId: string) {
    if (confirmation !== 'RESTORE') {
      throw new BadRequestException({ message: 'Type RESTORE to confirm database restoration.', code: 'BACKUP_RESTORE_CONFIRMATION_REQUIRED' });
    }
    return this.locked(async () => this.maintenance.run(async () => {
      let selected: Awaited<ReturnType<BackupService['requireValid']>> | undefined;
      let preRestore: Awaited<ReturnType<BackupService['createUnlocked']>> | undefined;
      try {
        selected = await this.requireValid(id);
        preRestore = await this.createUnlocked(BackupType.PRE_RESTORE, adminId, `Automatic rollback point before restoring ${selected.backup.filename}`);
        await this.db.$queryRawUnsafe('PRAGMA wal_checkpoint(TRUNCATE)');
        await this.db.$disconnect();
        await this.replaceDatabase(selected.path);
        await this.db.$connect();
        await this.db.applySqlitePragmas();
        await this.verifyConnectedDatabase();
        await this.preserveMetadataAfterRestore([selected.backup, preRestore]);
        await this.auditRestore(adminId, 'BACKUP_RESTORE_SUCCESS', id, { preRestoreBackupId: preRestore.id, filename: selected.backup.filename });
        return { restored: true, backup: selected.backup, preRestoreBackupId: preRestore.id };
      } catch (error) {
        let rollbackSucceeded = false;
        if (preRestore) {
          try {
            await this.db.$disconnect().catch(() => undefined);
            await this.replaceDatabase(this.backupPath(preRestore.filename));
            await this.db.$connect();
            await this.db.applySqlitePragmas();
            await this.verifyConnectedDatabase();
            rollbackSucceeded = true;
          } catch (rollbackError) {
            this.logger.error({ event: 'backup_restore_rollback_failed', error: rollbackError instanceof Error ? rollbackError.message : 'unknown' });
          }
        } else {
          await this.db.$connect().then(() => this.db.applySqlitePragmas()).catch(() => undefined);
        }
        await this.auditRestore(adminId, 'BACKUP_RESTORE_FAILED', id, {
          preRestoreBackupId: preRestore?.id,
          rollbackSucceeded,
          error: error instanceof Error ? error.message.slice(0, 500) : 'unknown',
        }).catch(() => undefined);
        throw new BadRequestException({
          message: rollbackSucceeded ? 'Restore failed; the pre-restore database was recovered.' : 'Restore failed and automatic recovery could not be verified.',
          code: 'BACKUP_RESTORE_FAILED',
        });
      }
    }));
  }
}
