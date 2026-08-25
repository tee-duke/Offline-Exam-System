import { ValidationPipe } from '@nestjs/common';
import { AttemptStatus, AuditActorType } from '@prisma/client';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { runWithAuditCorrelation } from '../src/common/audit-context';
import { AuditService } from '../src/common/audit.service';
import { IS_PUBLIC_KEY } from '../src/common/decorators/public.decorator';
import { ROLES_KEY } from '../src/common/decorators/roles.decorator';
import { MaintenanceService } from '../src/common/maintenance';
import { AttemptsService } from '../src/modules/attempts/attempt.service';
import { SystemController, usableLanAddresses } from '../src/modules/system/system';
import { UpdateSettingsDto } from '../src/modules/system/settings.dto';
import { DEFAULT_SETTINGS, SettingsService } from '../src/modules/system/settings.service';

function settingsDatabase(initial: Record<string, string> = {}) {
  const values = new Map(Object.entries(initial));
  const db = {
    values,
    systemSetting: {
      findMany: jest.fn(async ({ where }: { where?: { key?: { in?: string[] } } } = {}) => {
        const allowed = where?.key?.in;
        return [...values].filter(([key]) => !allowed || allowed.includes(key)).map(([key, value]) => ({ key, value }));
      }),
      upsert: jest.fn(async ({ where, create, update }: { where: { key: string }; create: { value: string }; update: { value: string } }) => {
        values.set(where.key, values.has(where.key) ? update.value : create.value);
        return { key: where.key, value: values.get(where.key)! };
      }),
    },
    $transaction: jest.fn(async (operations: Array<Promise<unknown>>) => Promise.all(operations)),
  };
  return db;
}

describe('typed system settings', () => {
  it('validates lengths, number bounds, booleans, and HH:mm values', async () => {
    const invalid = plainToInstance(UpdateSettingsDto, {
      schoolName: 'x',
      serverDisplayName: 'y'.repeat(121),
      defaultQuizQuestionCount: 0,
      showCorrectionsAfterSubmission: 'true',
      backupTime: '24:61',
    });
    expect((await validate(invalid)).map((error) => error.property)).toEqual(expect.arrayContaining([
      'schoolName', 'serverDisplayName', 'defaultQuizQuestionCount', 'showCorrectionsAfterSubmission', 'backupTime',
    ]));
    await expect(validate(plainToInstance(UpdateSettingsDto, {
      schoolName: 'Central School', serverDisplayName: 'Exam Server', defaultQuizQuestionCount: 20,
      showCorrectionsAfterSubmission: false, backupScheduleEnabled: true, backupTime: '23:59',
    }))).resolves.toHaveLength(0);
    const pipe = new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true });
    await expect(pipe.transform(
      { schoolName: 'Safe School', JWT_SECRET: 'must-not-be-stored' },
      { type: 'body', metatype: UpdateSettingsDto },
    )).rejects.toMatchObject({ response: expect.objectContaining({ message: expect.arrayContaining([expect.stringContaining('JWT_SECRET')]) }) });
  });

  it('returns typed defaults and persists canonical string storage with safe before/after audit values', async () => {
    const db = settingsDatabase();
    const audit = { record: jest.fn(async () => ({ id: 'audit' })) };
    const service = new SettingsService(db as never, audit as never);
    await expect(service.get()).resolves.toMatchObject({
      ...DEFAULT_SETTINGS,
      localServerDisplayName: DEFAULT_SETTINGS.serverDisplayName,
    });
    const updated = await service.update({
      schoolName: '  Unity School  ',
      serverDisplayName: '  Unity Exam Server ',
      defaultQuizQuestionCount: 25,
      showCorrectionsAfterSubmission: false,
      backupScheduleEnabled: false,
      backupTime: '04:30',
    }, 'admin-one');
    expect(updated).toMatchObject({
      schoolName: 'Unity School', serverDisplayName: 'Unity Exam Server', defaultQuizQuestionCount: 25,
      showCorrectionsAfterSubmission: false, backupScheduleEnabled: false, backupTime: '04:30',
    });
    expect(Object.fromEntries(db.values)).toMatchObject({
      schoolName: 'Unity School', serverDisplayName: 'Unity Exam Server', defaultQuizQuestionCount: '25',
      showCorrectionsAfterSubmission: 'false', backupScheduleEnabled: 'false', backupTime: '04:30',
    });
    expect(audit.record).toHaveBeenCalledWith('admin-one', 'SETTINGS_UPDATE', 'SystemSetting', undefined, expect.objectContaining({
      changedKeys: expect.arrayContaining(['schoolName', 'serverDisplayName', 'defaultQuizQuestionCount']),
      before: expect.objectContaining({ schoolName: DEFAULT_SETTINGS.schoolName }),
      after: expect.objectContaining({ schoolName: 'Unity School' }),
    }));
  });

  it('exposes branding separately and supports the existing display-name alias without storing it', async () => {
    const db = settingsDatabase({ localServerDisplayName: 'Legacy Server' });
    const service = new SettingsService(db as never, { record: jest.fn() } as never);
    expect(service.publicSettings(await service.get())).toEqual({ schoolName: 'Local School', serverDisplayName: 'Legacy Server' });
    await service.update({ localServerDisplayName: 'Canonical Server' }, 'admin-one');
    expect(db.values.get('serverDisplayName')).toBe('Canonical Server');
    expect(db.values.has('JWT_SECRET')).toBe(false);
  });

  it('applies the typed corrections setting to attempt corrections', async () => {
    const db = settingsDatabase({ showCorrectionsAfterSubmission: 'false' });
    const settings = new SettingsService(db as never, { record: jest.fn() } as never);
    const attemptsDb = {
      attempt: {
        findUnique: jest.fn(async () => ({
          id: 'attempt', studentId: 'student-one', status: AttemptStatus.SUBMITTED, questions: [],
        })),
      },
    };
    const attempts = new AttemptsService(attemptsDb as never, settings);
    await expect(attempts.corrections('attempt', { sub: 'student-one', role: 'STUDENT' })).rejects.toMatchObject({
      response: expect.objectContaining({ code: 'CORRECTIONS_DISABLED' }),
    });
  });

  it('marks administrative settings/network routes as admin-only and branding/health as public', () => {
    expect(Reflect.getMetadata(ROLES_KEY, SystemController.prototype.settings)).toEqual(['ADMIN']);
    expect(Reflect.getMetadata(ROLES_KEY, SystemController.prototype.update)).toEqual(['ADMIN']);
    expect(Reflect.getMetadata(ROLES_KEY, SystemController.prototype.network)).toEqual(['ADMIN']);
    expect(Reflect.getMetadata(IS_PUBLIC_KEY, SystemController.prototype.publicSettings)).toBe(true);
    expect(Reflect.getMetadata(IS_PUBLIC_KEY, SystemController.prototype.health)).toBe(true);
  });
});

describe('system health and network', () => {
  function controller(options: { databaseFails?: boolean; dataDirectory?: string; maintenance?: MaintenanceService } = {}) {
    const db = { $queryRawUnsafe: jest.fn(async () => {
      if (options.databaseFails) throw new Error('database unavailable');
      return [{ value: 1 }];
    }) };
    const config = { getOrThrow: jest.fn((key: string) => ({
      DATA_DIRECTORY: options.dataDirectory ?? '/tmp/offline-exam-health-test',
      APP_VERSION: '1.2.3',
      PORT: 5000,
    })[key]) };
    const settings = { get: jest.fn(async () => DEFAULT_SETTINGS), publicSettings: jest.fn((value) => value) };
    const backups = { schedulerStatus: jest.fn(async () => ({ enabled: true, time: '02:00', timeZone: 'Africa/Lagos', lastSuccessfulBackupAt: null, operationInProgress: false })) };
    return new SystemController(db as never, options.maintenance ?? new MaintenanceService(), config as never, settings as never, backups as never);
  }

  it('reports safe successful health including current time and backup scheduler status', async () => {
    const health = await controller().health();
    expect(health).toMatchObject({
      status: 'ok', version: '1.2.3', database: 'ok', dataDirectoryWritable: true,
      maintenanceMode: false, backupScheduler: { enabled: true, time: '02:00' },
    });
    expect(health.currentTime).toMatch(/^\d{4}-\d{2}-\d{2}T/);
    expect(health.uptimeSeconds).toEqual(expect.any(Number));
    expect(JSON.stringify(health)).not.toMatch(/password|secret|token|database_url/i);
  });

  it('degrades safely for database and directory failures and reports maintenance', async () => {
    const maintenance = new MaintenanceService();
    await maintenance.run(async () => {
      const health = await controller({ databaseFails: true, dataDirectory: '/dev/null/not-a-directory', maintenance }).health();
      expect(health).toMatchObject({ status: 'degraded', database: 'unavailable', dataDirectoryWritable: false, maintenanceMode: true });
    });
  });

  it('filters, deduplicates, sorts, and constructs only usable IPv4 LAN URLs', () => {
    expect(usableLanAddresses({
      lo: [{ address: '127.0.0.1', netmask: '255.0.0.0', family: 'IPv4', mac: 'x', internal: true, cidr: '127.0.0.1/8' }],
      eth0: [
        { address: '192.168.1.20', netmask: '255.255.255.0', family: 'IPv4', mac: 'secret', internal: false, cidr: '192.168.1.20/24' },
        { address: 'fe80::1', netmask: 'ffff::', family: 'IPv6', mac: 'secret', internal: false, cidr: 'fe80::1/64', scopeid: 1 },
      ],
      wlan0: [
        { address: '10.0.0.8', netmask: '255.255.255.0', family: 'IPv4', mac: 'secret', internal: false, cidr: '10.0.0.8/24' },
        { address: '169.254.1.2', netmask: '255.255.0.0', family: 'IPv4', mac: 'secret', internal: false, cidr: '169.254.1.2/16' },
        { address: '192.168.1.20', netmask: '255.255.255.0', family: 'IPv4', mac: 'secret', internal: false, cidr: '192.168.1.20/24' },
      ],
    }, 5000)).toEqual([
      { address: '10.0.0.8', url: 'http://10.0.0.8:5000' },
      { address: '192.168.1.20', url: 'http://192.168.1.20:5000' },
    ]);
    expect(usableLanAddresses({}, 5000)).toEqual([]);
  });
});

describe('reusable audit logging', () => {
  it('records actors/correlation and recursively removes credentials, PINs, tokens, secrets, hashes, CSV files, and buffers', async () => {
    const writes: Array<Record<string, unknown>> = [];
    const audit = new AuditService({ auditLog: { create: jest.fn(async ({ data }) => {
      writes.push(data);
      return data;
    }) } } as never);
    await runWithAuditCorrelation('request-123', () => audit.record('admin-one', 'SAFE_ACTION', 'Student', 'student-one', {
      password: 'plain-password',
      nested: { pin: '1234', token: 'jwt-token', JWT_SECRET: 'secret', passwordHash: 'hash' },
      rawCsvFile: 'exam,subject\nJAMB,MATH',
      attachment: Buffer.from('private'),
      safe: 'visible',
    }));
    expect(writes[0]).toMatchObject({
      adminId: 'admin-one', actorType: AuditActorType.ADMIN, actorId: 'admin-one', action: 'SAFE_ACTION',
      correlationId: 'request-123', metadata: {
        password: '[REDACTED]',
        nested: { pin: '[REDACTED]', token: '[REDACTED]', JWT_SECRET: '[REDACTED]', passwordHash: '[REDACTED]' },
        rawCsvFile: '[REDACTED]', attachment: '[REDACTED]', safe: 'visible',
      },
    });
    const serialized = JSON.stringify(writes[0]);
    for (const secret of ['plain-password', '1234', 'jwt-token', 'secret', 'hash', 'JAMB,MATH', 'private']) expect(serialized).not.toContain(secret);
  });

  it('supports student and system actors without administrator foreign keys', async () => {
    const create = jest.fn(async ({ data }) => data);
    const audit = new AuditService({ auditLog: { create } } as never);
    await audit.recordStudent('student-one', 'STUDENT_EVENT');
    await audit.recordSystem('SYSTEM_EVENT');
    expect(create.mock.calls[0][0].data).toMatchObject({ adminId: undefined, actorType: AuditActorType.STUDENT, actorId: 'student-one' });
    expect(create.mock.calls[1][0].data).toMatchObject({ adminId: undefined, actorType: AuditActorType.SYSTEM, actorId: undefined });
  });
});
