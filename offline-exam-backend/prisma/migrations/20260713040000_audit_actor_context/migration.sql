ALTER TABLE "AuditLog" ADD COLUMN "actorType" TEXT NOT NULL DEFAULT 'SYSTEM';
ALTER TABLE "AuditLog" ADD COLUMN "actorId" TEXT;
ALTER TABLE "AuditLog" ADD COLUMN "correlationId" TEXT;

UPDATE "AuditLog"
SET "actorType" = CASE WHEN "adminId" IS NULL THEN 'SYSTEM' ELSE 'ADMIN' END,
    "actorId" = "adminId";

CREATE INDEX "AuditLog_actorType_actorId_createdAt_idx" ON "AuditLog"("actorType", "actorId", "createdAt");
CREATE INDEX "AuditLog_correlationId_idx" ON "AuditLog"("correlationId");
