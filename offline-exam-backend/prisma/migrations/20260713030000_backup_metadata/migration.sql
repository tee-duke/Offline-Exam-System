PRAGMA foreign_keys=OFF;

CREATE TABLE "new_Backup" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "kind" TEXT NOT NULL,
    "filename" TEXT NOT NULL,
    "size" INTEGER NOT NULL,
    "checksum" TEXT NOT NULL,
    "createdById" TEXT,
    "reason" TEXT,
    "integrityStatus" TEXT NOT NULL DEFAULT 'UNKNOWN',
    "isProtected" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "Backup_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "Admin" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

INSERT INTO "new_Backup" ("id", "kind", "filename", "size", "checksum", "isProtected", "createdAt")
SELECT "id", "kind", "filename", "size", "checksum", "isProtected", "createdAt" FROM "Backup";

DROP TABLE "Backup";
ALTER TABLE "new_Backup" RENAME TO "Backup";
CREATE UNIQUE INDEX "Backup_filename_key" ON "Backup"("filename");
CREATE INDEX "Backup_createdAt_idx" ON "Backup"("createdAt");
CREATE INDEX "Backup_kind_createdAt_idx" ON "Backup"("kind", "createdAt");
CREATE INDEX "Backup_integrityStatus_createdAt_idx" ON "Backup"("integrityStatus", "createdAt");
CREATE INDEX "Backup_createdById_createdAt_idx" ON "Backup"("createdById", "createdAt");

PRAGMA foreign_keys=ON;
