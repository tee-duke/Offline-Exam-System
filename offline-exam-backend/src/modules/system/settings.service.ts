import { BadRequestException, Injectable } from '@nestjs/common';
import { AuditService } from '../../common/audit.service';
import { PrismaService } from '../../database/prisma.service';
import { UpdateSettingsDto } from './settings.dto';

export const DEFAULT_SETTINGS = {
  schoolName: 'Local School',
  serverDisplayName: 'Exam Server',
  defaultQuizQuestionCount: 10,
  showCorrectionsAfterSubmission: true,
  backupScheduleEnabled: true,
  backupTime: '02:00',
} as const;

export type SystemSettings = {
  schoolName: string;
  serverDisplayName: string;
  defaultQuizQuestionCount: number;
  showCorrectionsAfterSubmission: boolean;
  backupScheduleEnabled: boolean;
  backupTime: string;
};

const SETTING_KEYS = Object.keys(DEFAULT_SETTINGS) as Array<keyof SystemSettings>;

@Injectable()
export class SettingsService {
  constructor(private readonly db: PrismaService, private readonly audit: AuditService) {}

  private parse(rows: Array<{ key: string; value: string }>): SystemSettings {
    const values = Object.fromEntries(rows.map((row) => [row.key, row.value]));
    const count = Number(values.defaultQuizQuestionCount);
    const backupTime = /^([01]\d|2[0-3]):[0-5]\d$/.test(values.backupTime ?? '') ? values.backupTime : DEFAULT_SETTINGS.backupTime;
    return {
      schoolName: values.schoolName?.trim() || DEFAULT_SETTINGS.schoolName,
      serverDisplayName: values.serverDisplayName?.trim() || values.localServerDisplayName?.trim() || DEFAULT_SETTINGS.serverDisplayName,
      defaultQuizQuestionCount: Number.isInteger(count) && count >= 1 && count <= 100 ? count : DEFAULT_SETTINGS.defaultQuizQuestionCount,
      showCorrectionsAfterSubmission: values.showCorrectionsAfterSubmission === undefined
        ? DEFAULT_SETTINGS.showCorrectionsAfterSubmission
        : values.showCorrectionsAfterSubmission === 'true',
      backupScheduleEnabled: values.backupScheduleEnabled === undefined
        ? DEFAULT_SETTINGS.backupScheduleEnabled
        : values.backupScheduleEnabled === 'true',
      backupTime,
    };
  }

  async get(): Promise<SystemSettings & { localServerDisplayName: string }> {
    const rows = await this.db.systemSetting.findMany({
      where: { key: { in: [...SETTING_KEYS, 'localServerDisplayName'] } },
      select: { key: true, value: true },
    });
    const settings = this.parse(rows);
    return { ...settings, localServerDisplayName: settings.serverDisplayName };
  }

  async getValue<K extends keyof SystemSettings>(key: K): Promise<SystemSettings[K]> {
    const settings = await this.get();
    return settings[key];
  }

  publicSettings(settings: SystemSettings) {
    return { schoolName: settings.schoolName, serverDisplayName: settings.serverDisplayName };
  }

  async update(dto: UpdateSettingsDto, adminId: string) {
    const provided = Object.entries(dto).filter(([, value]) => value !== undefined);
    if (!provided.length) {
      throw new BadRequestException({ message: 'At least one setting must be supplied.', code: 'SETTINGS_EMPTY' });
    }
    if (dto.serverDisplayName && dto.localServerDisplayName && dto.serverDisplayName.trim() !== dto.localServerDisplayName.trim()) {
      throw new BadRequestException({ message: 'Conflicting server display names were supplied.', code: 'SETTINGS_CONFLICT' });
    }
    const before = await this.get();
    const changes: Partial<SystemSettings> = {};
    if (dto.schoolName !== undefined) changes.schoolName = dto.schoolName.trim();
    const serverDisplayName = dto.serverDisplayName ?? dto.localServerDisplayName;
    if (serverDisplayName !== undefined) changes.serverDisplayName = serverDisplayName.trim();
    if (dto.defaultQuizQuestionCount !== undefined) changes.defaultQuizQuestionCount = dto.defaultQuizQuestionCount;
    if (dto.showCorrectionsAfterSubmission !== undefined) changes.showCorrectionsAfterSubmission = dto.showCorrectionsAfterSubmission;
    if (dto.backupScheduleEnabled !== undefined) changes.backupScheduleEnabled = dto.backupScheduleEnabled;
    if (dto.backupTime !== undefined) changes.backupTime = dto.backupTime;
    if (!Object.keys(changes).length) {
      throw new BadRequestException({ message: 'At least one recognized setting must be supplied.', code: 'SETTINGS_EMPTY' });
    }

    await this.db.$transaction(Object.entries(changes).map(([key, value]) => this.db.systemSetting.upsert({
      where: { key },
      create: { key, value: String(value) },
      update: { value: String(value) },
    })));
    const after = { ...before, ...changes } as SystemSettings & { localServerDisplayName: string };
    after.localServerDisplayName = after.serverDisplayName;
    await this.audit.record(adminId, 'SETTINGS_UPDATE', 'SystemSetting', undefined, {
      changedKeys: Object.keys(changes),
      before: Object.fromEntries(Object.keys(changes).map((key) => [key, before[key as keyof SystemSettings]])),
      after: Object.fromEntries(Object.keys(changes).map((key) => [key, after[key as keyof SystemSettings]])),
    });
    return after;
  }
}
