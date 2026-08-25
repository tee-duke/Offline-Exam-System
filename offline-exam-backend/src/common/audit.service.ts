import { Injectable } from '@nestjs/common';
import { AuditActorType, Prisma } from '@prisma/client';
import { PrismaService } from '../database/prisma.service';
import { currentAuditCorrelation } from './audit-context';

const sensitiveKey = /(password|pin|token|secret|authorization|cookie|credential|hash|raw.?csv|csv.?file)/i;
const REDACTED = '[REDACTED]';

function sanitize(value: unknown, key = '', depth = 0, seen = new WeakSet<object>()): unknown {
  if (sensitiveKey.test(key)) return REDACTED;
  if (value === null || value === undefined || typeof value === 'boolean') return value ?? null;
  if (typeof value === 'number') return Number.isFinite(value) ? value : String(value);
  if (typeof value === 'bigint') return value.toString();
  if (typeof value === 'string') return value.length > 1_000 ? `${value.slice(0, 1_000)}…` : value;
  if (value instanceof Date) return value.toISOString();
  if (Buffer.isBuffer(value)) return REDACTED;
  if (depth >= 6 || typeof value !== 'object') return '[TRUNCATED]';
  if (seen.has(value)) return '[CIRCULAR]';
  seen.add(value);
  if (Array.isArray(value)) return value.slice(0, 50).map((entry) => sanitize(entry, key, depth + 1, seen));
  return Object.fromEntries(
    Object.entries(value as Record<string, unknown>)
      .slice(0, 50)
      .map(([entryKey, entryValue]) => [entryKey, sanitize(entryValue, entryKey, depth + 1, seen)]),
  );
}

export type AuditActor = { type: AuditActorType; id?: string };

@Injectable()
export class AuditService {
  constructor(private readonly db: PrismaService) {}

  sanitizeMetadata(metadata?: object) {
    return metadata ? sanitize(metadata) as Prisma.InputJsonValue : undefined;
  }

  data(
    actor: AuditActor,
    action: string,
    entityType?: string,
    entityId?: string,
    metadata?: object,
  ): Prisma.AuditLogUncheckedCreateInput {
    return {
      actorType: actor.type,
      actorId: actor.id,
      action,
      entityType,
      entityId,
      metadata: this.sanitizeMetadata(metadata),
      correlationId: currentAuditCorrelation(),
      adminId: actor.type === AuditActorType.ADMIN ? actor.id : undefined,
    };
  }

  record(adminId: string, action: string, entityType?: string, entityId?: string, metadata?: object) {
    return this.db.auditLog.create({
      data: this.data({ type: AuditActorType.ADMIN, id: adminId }, action, entityType, entityId, metadata),
    });
  }

  recordStudent(studentId: string, action: string, entityType?: string, entityId?: string, metadata?: object) {
    return this.db.auditLog.create({
      data: this.data({ type: AuditActorType.STUDENT, id: studentId }, action, entityType, entityId, metadata),
    });
  }

  recordSystem(action: string, entityType?: string, entityId?: string, metadata?: object) {
    return this.db.auditLog.create({
      data: this.data({ type: AuditActorType.SYSTEM }, action, entityType, entityId, metadata),
    });
  }
}
