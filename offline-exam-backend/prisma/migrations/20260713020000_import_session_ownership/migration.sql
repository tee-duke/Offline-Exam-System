PRAGMA foreign_keys=OFF;

CREATE TABLE "new_ImportSession" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "tokenHash" TEXT NOT NULL,
    "adminId" TEXT,
    "status" TEXT NOT NULL DEFAULT 'PREVIEWED',
    "payload" JSONB NOT NULL,
    "validCount" INTEGER NOT NULL,
    "invalidCount" INTEGER NOT NULL,
    "expiresAt" DATETIME NOT NULL,
    "consumedAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "ImportSession_adminId_fkey" FOREIGN KEY ("adminId") REFERENCES "Admin" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

INSERT INTO "new_ImportSession" ("id", "tokenHash", "status", "payload", "validCount", "invalidCount", "expiresAt", "createdAt", "updatedAt")
SELECT "id", "tokenHash", "status", "payload", "validCount", "invalidCount", "expiresAt", "createdAt", "updatedAt" FROM "ImportSession";

DROP TABLE "ImportSession";
ALTER TABLE "new_ImportSession" RENAME TO "ImportSession";
CREATE UNIQUE INDEX "ImportSession_tokenHash_key" ON "ImportSession"("tokenHash");
CREATE INDEX "ImportSession_status_expiresAt_idx" ON "ImportSession"("status", "expiresAt");
CREATE INDEX "ImportSession_adminId_status_expiresAt_idx" ON "ImportSession"("adminId", "status", "expiresAt");

PRAGMA foreign_keys=ON;
