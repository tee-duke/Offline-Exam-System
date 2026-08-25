import { BackupIntegrityStatus, BackupType, PrismaClient } from '@prisma/client';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'fs/promises';
import { tmpdir } from 'os';
import { join } from 'path';
import { ROLES_KEY } from '../src/common/decorators/roles.decorator';
import { AuditService } from '../src/common/audit.service';
import { MaintenanceService } from '../src/common/maintenance';
import { BackupController } from '../src/modules/backups/backup.controller';
import { BackupListQueryDto } from '../src/modules/backups/backup.dto';
import { isoWeekKey, retentionDeletionIds, type RetentionBackup } from '../src/modules/backups/backup.retention';
import { BackupService } from '../src/modules/backups/backup.service';
import { SettingsService } from '../src/modules/system/settings.service';

const ADMIN_ID = 'admin-one';

type TestDatabase = PrismaClient & { applySqlitePragmas: () => Promise<void> };

async function createFixture() {
  const root = await mkdtemp(join(tmpdir(), 'offline-exam-backup-test-'));
  const databasePath = join(root, 'database', 'exam.db');
  const backupDirectory = join(root, 'backups');
  await mkdir(join(root, 'database'), { recursive: true });
  await mkdir(backupDirectory, { recursive: true });
  const client = new PrismaClient({ datasourceUrl: `file:${databasePath}`, log: ['error'] }) as TestDatabase;
  client.applySqlitePragmas = async () => {
    await client.$queryRawUnsafe('PRAGMA foreign_keys = ON');
    await client.$queryRawUnsafe('PRAGMA journal_mode = WAL');
    await client.$queryRawUnsafe('PRAGMA busy_timeout = 5000');
  };
  await client.$connect();
  for (const sql of [
    'CREATE TABLE "Admin" ("id" TEXT PRIMARY KEY, "username" TEXT NOT NULL UNIQUE, "passwordHash" TEXT NOT NULL, "mustChangePassword" BOOLEAN NOT NULL DEFAULT 0, "sessionVersion" INTEGER NOT NULL DEFAULT 1, "isActive" BOOLEAN NOT NULL DEFAULT 1, "lastLoginAt" DATETIME, "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP, "updatedAt" DATETIME NOT NULL)',
    'CREATE TABLE "Student" ("id" TEXT PRIMARY KEY)',
    'CREATE TABLE "Examination" ("id" TEXT PRIMARY KEY)',
    'CREATE TABLE "Subject" ("id" TEXT PRIMARY KEY)',
    'CREATE TABLE "Question" ("id" TEXT PRIMARY KEY)',
    'CREATE TABLE "SystemSetting" ("key" TEXT PRIMARY KEY, "value" TEXT NOT NULL, "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP, "updatedAt" DATETIME NOT NULL)',
    'CREATE TABLE "Backup" ("id" TEXT PRIMARY KEY, "kind" TEXT NOT NULL, "filename" TEXT NOT NULL UNIQUE, "size" INTEGER NOT NULL, "checksum" TEXT NOT NULL, "createdById" TEXT, "reason" TEXT, "integrityStatus" TEXT NOT NULL DEFAULT \'UNKNOWN\', "isProtected" BOOLEAN NOT NULL DEFAULT 0, "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP, FOREIGN KEY ("createdById") REFERENCES "Admin"("id") ON DELETE SET NULL ON UPDATE CASCADE)',
    'CREATE TABLE "AuditLog" ("id" TEXT PRIMARY KEY, "adminId" TEXT, "actorType" TEXT NOT NULL DEFAULT \'SYSTEM\', "actorId" TEXT, "action" TEXT NOT NULL, "entityType" TEXT, "entityId" TEXT, "metadata" JSONB, "correlationId" TEXT, "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP, FOREIGN KEY ("adminId") REFERENCES "Admin"("id") ON DELETE SET NULL ON UPDATE CASCADE)',
  ]) await client.$executeRawUnsafe(sql);
  await client.$executeRawUnsafe(
    `INSERT INTO "Admin" ("id","username","passwordHash","updatedAt") VALUES ('${ADMIN_ID}','admin','hash',CURRENT_TIMESTAMP)`,
  );
  await client.$executeRawUnsafe(
    "INSERT INTO \"SystemSetting\" (\"key\",\"value\",\"updatedAt\") VALUES ('marker','original',CURRENT_TIMESTAMP),('backupScheduleEnabled','true',CURRENT_TIMESTAMP),('backupTime','02:00',CURRENT_TIMESTAMP)",
  );
  await client.applySqlitePragmas();
  const config = {
    getOrThrow: jest.fn((key: string) => {
      if (key === 'DATABASE_URL') return `file:${databasePath}`;
      if (key === 'BACKUP_DIRECTORY') return backupDirectory;
      throw new Error(`Unexpected configuration key ${key}`);
    }),
  };
  const maintenance = new MaintenanceService();
  const audit = new AuditService(client as never);
  const settings = new SettingsService(client as never, audit);
  const service = new BackupService(client as never, audit, maintenance, config as never, settings);
  return { root, databasePath, backupDirectory, client, maintenance, settings, service };
}

describe('API-managed SQLite backups', () => {
  let fixture: Awaited<ReturnType<typeof createFixture>>;

  beforeEach(async () => {
    fixture = await createFixture();
  });

  afterEach(async () => {
    await fixture.client.$disconnect().catch(() => undefined);
    await rm(fixture.root, { recursive: true, force: true });
  });

  it('creates a SQLite-safe manual snapshot with metadata, checksum, integrity, creator, reason, and audit', async () => {
    const backup = await fixture.service.create(BackupType.MANUAL, ADMIN_ID, 'Before school session');
    expect(backup).toMatchObject({
      id: expect.any(String),
      type: BackupType.MANUAL,
      kind: BackupType.MANUAL,
      filename: expect.stringMatching(/^offline-exam-manual-.*\.db$/),
      size: expect.any(Number),
      checksum: expect.stringMatching(/^[a-f0-9]{64}$/),
      createdBy: ADMIN_ID,
      reason: 'Before school session',
      integrityStatus: BackupIntegrityStatus.VALID,
    });
    expect(backup).not.toHaveProperty('path');
    expect((await readFile(join(fixture.backupDirectory, backup.filename))).length).toBe(backup.size);
    await expect(fixture.client.auditLog.findFirst({ where: { action: 'BACKUP_CREATE', entityId: backup.id } })).resolves.toMatchObject({ adminId: ADMIN_ID });
  });

  it('lists backup metadata with stable bounded pagination', async () => {
    await fixture.service.create(BackupType.MANUAL, ADMIN_ID);
    await fixture.service.create(BackupType.MANUAL, ADMIN_ID);
    const result = await fixture.service.list(Object.assign(new BackupListQueryDto(), { page: 1, pageSize: 1 }));
    expect(result.items).toHaveLength(1);
    expect(result.pagination).toEqual({ page: 1, pageSize: 1, total: 2, totalPages: 2 });
    expect(result.items[0]).not.toHaveProperty('path');
  });

  it('applies startup retention to both metadata and files consistently', async () => {
    const first = await fixture.service.create(BackupType.STARTUP);
    await fixture.service.create(BackupType.STARTUP);
    await fixture.service.create(BackupType.STARTUP);
    await expect(fixture.client.backup.count({ where: { type: BackupType.STARTUP } })).resolves.toBe(2);
    await expect(readFile(join(fixture.backupDirectory, first.filename))).rejects.toMatchObject({ code: 'ENOENT' });
  });

  it('downloads only metadata-referenced contained files and rejects traversal metadata', async () => {
    const backup = await fixture.service.create(BackupType.MANUAL, ADMIN_ID);
    await expect(fixture.service.pathFor(backup.id)).resolves.toMatchObject({
      backup: expect.objectContaining({ id: backup.id }),
      path: join(fixture.backupDirectory, backup.filename),
    });
    await fixture.client.backup.update({ where: { id: backup.id }, data: { filename: '../outside.db' } });
    await expect(fixture.service.pathFor(backup.id)).rejects.toMatchObject({ response: expect.objectContaining({ code: 'BACKUP_PATH_INVALID' }) });
  });

  it('rejects a concurrent backup operation with a stable conflict code', async () => {
    const internal = fixture.service as unknown as { operationActive: boolean };
    internal.operationActive = true;
    await expect(fixture.service.create(BackupType.MANUAL, ADMIN_ID)).rejects.toMatchObject({
      response: expect.objectContaining({ code: 'BACKUP_OPERATION_IN_PROGRESS' }),
    });
    internal.operationActive = false;
  });

  it('rejects corrupt backup bytes and marks metadata invalid', async () => {
    const backup = await fixture.service.create(BackupType.MANUAL, ADMIN_ID);
    await writeFile(join(fixture.backupDirectory, backup.filename), 'not sqlite');
    await expect(fixture.service.pathFor(backup.id)).rejects.toMatchObject({ response: expect.objectContaining({ code: 'BACKUP_INTEGRITY_FAILED' }) });
    await expect(fixture.client.backup.findUnique({ where: { id: backup.id } })).resolves.toMatchObject({ integrityStatus: BackupIntegrityStatus.INVALID });
  });

  it('restores a disposable database, creates a pre-restore backup, preserves metadata, and audits success', async () => {
    const selected = await fixture.service.create(BackupType.MANUAL, ADMIN_ID, 'Known good state');
    await fixture.client.systemSetting.update({ where: { key: 'marker' }, data: { value: 'changed' } });
    const restored = await fixture.service.restore(selected.id, 'RESTORE', ADMIN_ID);
    expect(restored).toMatchObject({ restored: true, preRestoreBackupId: expect.any(String) });
    await expect(fixture.client.systemSetting.findUnique({ where: { key: 'marker' } })).resolves.toMatchObject({ value: 'original' });
    await expect(fixture.client.backup.findUnique({ where: { id: selected.id } })).resolves.toBeTruthy();
    await expect(fixture.client.backup.findUnique({ where: { id: restored.preRestoreBackupId } })).resolves.toMatchObject({ type: BackupType.PRE_RESTORE });
    await expect(fixture.client.auditLog.findFirst({ where: { action: 'BACKUP_RESTORE_SUCCESS', entityId: selected.id } })).resolves.toBeTruthy();
    expect(fixture.maintenance.isActive()).toBe(false);
  });

  it('requires explicit restoration confirmation', async () => {
    const selected = await fixture.service.create(BackupType.MANUAL, ADMIN_ID);
    await expect(fixture.service.restore(selected.id, 'yes', ADMIN_ID)).rejects.toMatchObject({
      response: expect.objectContaining({ code: 'BACKUP_RESTORE_CONFIRMATION_REQUIRED' }),
    });
    expect(fixture.maintenance.isActive()).toBe(false);
  });

  it('rolls back to the pre-restore snapshot and clears maintenance after post-copy verification failure', async () => {
    const selected = await fixture.service.create(BackupType.MANUAL, ADMIN_ID);
    await fixture.client.systemSetting.update({ where: { key: 'marker' }, data: { value: 'must-survive' } });
    const originalPragmas = fixture.client.applySqlitePragmas.bind(fixture.client);
    let calls = 0;
    fixture.client.applySqlitePragmas = async () => {
      calls += 1;
      if (calls === 1) throw new Error('simulated post-copy failure');
      await originalPragmas();
    };
    await expect(fixture.service.restore(selected.id, 'RESTORE', ADMIN_ID)).rejects.toMatchObject({
      response: expect.objectContaining({ code: 'BACKUP_RESTORE_FAILED' }),
    });
    await expect(fixture.client.systemSetting.findUnique({ where: { key: 'marker' } })).resolves.toMatchObject({ value: 'must-survive' });
    await expect(fixture.client.auditLog.findFirst({ where: { action: 'BACKUP_RESTORE_FAILED', entityId: selected.id } })).resolves.toMatchObject({
      metadata: expect.objectContaining({ rollbackSucceeded: true }),
    });
    expect(fixture.maintenance.isActive()).toBe(false);
  });

  it('runs a daily backup once at the configured local time', async () => {
    const now = new Date(2026, 6, 13, 2, 0, 0);
    await expect(fixture.service.scheduledTick(now)).resolves.toBe(true);
    await expect(fixture.service.scheduledTick(now)).resolves.toBe(false);
    await expect(fixture.client.backup.count({ where: { type: BackupType.DAILY } })).resolves.toBe(1);
  });
});

describe('backup retention calculations', () => {
  const item = (id: string, type: BackupType, date: string, protectedItem = false): RetentionBackup => ({
    id,
    type,
    createdAt: new Date(date),
    integrityStatus: BackupIntegrityStatus.VALID,
    isProtected: protectedItem,
  });

  it('calculates ISO weeks correctly across year boundaries', () => {
    expect(isoWeekKey(new Date('2020-12-31T12:00:00.000Z'))).toBe('2020-W53');
    expect(isoWeekKey(new Date('2021-01-01T12:00:00.000Z'))).toBe('2020-W53');
    expect(isoWeekKey(new Date('2021-01-04T12:00:00.000Z'))).toBe('2021-W01');
    expect(isoWeekKey(new Date('2024-12-30T12:00:00.000Z'))).toBe('2025-W01');
  });

  it('keeps seven latest daily snapshots, four weekly anchors, and all manual/pre-restore snapshots', () => {
    const daily = Array.from({ length: 35 }, (_, index) => item(
      `daily-${index}`,
      BackupType.DAILY,
      new Date(Date.UTC(2026, 0, 31 - index)).toISOString(),
    ));
    const items = [
      ...daily,
      item('manual-old', BackupType.MANUAL, '2020-01-01T00:00:00.000Z'),
      item('pre-restore-old', BackupType.PRE_RESTORE, '2020-01-02T00:00:00.000Z'),
      ...Array.from({ length: 6 }, (_, index) => item(`startup-${index}`, BackupType.STARTUP, new Date(Date.UTC(2026, 0, 20 - index)).toISOString())),
      ...Array.from({ length: 6 }, (_, index) => item(`import-${index}`, BackupType.PRE_IMPORT, new Date(Date.UTC(2026, 0, 20 - index)).toISOString())),
    ];
    const deleted = new Set(retentionDeletionIds(items));
    daily.slice(0, 7).forEach((backup) => expect(deleted.has(backup.id)).toBe(false));
    expect(deleted.has('manual-old')).toBe(false);
    expect(deleted.has('pre-restore-old')).toBe(false);
    expect(deleted.has('startup-2')).toBe(true);
    expect(deleted.has('import-3')).toBe(true);
    const retainedWeeklyKeys = new Set(daily.filter((backup) => !deleted.has(backup.id)).map((backup) => isoWeekKey(backup.createdAt)));
    expect(retainedWeeklyKeys.size).toBeGreaterThanOrEqual(4);
  });

  it('never selects the only valid backup for deletion', () => {
    const only = item('only-valid', BackupType.STARTUP, '2020-01-01T00:00:00.000Z');
    expect(retentionDeletionIds([only])).not.toContain(only.id);
  });
});

describe('backup controller authorization and download headers', () => {
  it('is admin-only and sends verified SQLite downloads with controlled names', async () => {
    expect(Reflect.getMetadata(ROLES_KEY, BackupController)).toEqual(['ADMIN']);
    const backup = { filename: 'offline-exam-manual.db' };
    const service = { pathFor: jest.fn(async () => ({ backup, path: '/safe/backups/offline-exam-manual.db' })) };
    const controller = new BackupController(service as never);
    const response = { type: jest.fn().mockReturnThis(), attachment: jest.fn().mockReturnThis(), sendFile: jest.fn().mockReturnThis() };
    await controller.download({ id: 'cbackup000000000000000001' }, response as never);
    expect(response.type).toHaveBeenCalledWith('application/vnd.sqlite3');
    expect(response.attachment).toHaveBeenCalledWith(backup.filename);
    expect(response.sendFile).toHaveBeenCalledWith('/safe/backups/offline-exam-manual.db');
  });
});
