import { BackupIntegrityStatus, BackupType } from '@prisma/client';

export type RetentionBackup = {
  id: string;
  type: BackupType;
  createdAt: Date;
  integrityStatus: BackupIntegrityStatus;
  isProtected: boolean;
};

export function isoWeekKey(value: Date) {
  const date = new Date(Date.UTC(value.getUTCFullYear(), value.getUTCMonth(), value.getUTCDate()));
  const day = date.getUTCDay() || 7;
  date.setUTCDate(date.getUTCDate() + 4 - day);
  const year = date.getUTCFullYear();
  const first = new Date(Date.UTC(year, 0, 1));
  const week = Math.ceil((((date.getTime() - first.getTime()) / 86_400_000) + 1) / 7);
  return `${year}-W${String(week).padStart(2, '0')}`;
}

/** Manual and pre-restore snapshots are permanent; daily snapshots provide seven latest plus four weekly anchors. */
export function retentionDeletionIds(items: RetentionBackup[]) {
  const sorted = [...items].sort((left, right) => right.createdAt.getTime() - left.createdAt.getTime());
  const keep = new Set<string>();
  for (const item of sorted) {
    if (item.isProtected || item.type === BackupType.MANUAL || item.type === BackupType.PRE_RESTORE) keep.add(item.id);
  }

  const daily = sorted.filter((item) => item.type === BackupType.DAILY && item.integrityStatus === BackupIntegrityStatus.VALID);
  daily.slice(0, 7).forEach((item) => keep.add(item.id));
  const weeks = new Set<string>();
  for (const item of daily) {
    const week = isoWeekKey(item.createdAt);
    if (weeks.has(week)) continue;
    weeks.add(week);
    keep.add(item.id);
    if (weeks.size === 4) break;
  }
  sorted.filter((item) => item.type === BackupType.PRE_IMPORT).slice(0, 3).forEach((item) => keep.add(item.id));
  sorted.filter((item) => item.type === BackupType.STARTUP).slice(0, 2).forEach((item) => keep.add(item.id));

  const valid = sorted.filter((item) => item.integrityStatus === BackupIntegrityStatus.VALID);
  if (valid.length) keep.add(valid[0].id);
  return sorted.filter((item) => !keep.has(item.id)).map((item) => item.id);
}

