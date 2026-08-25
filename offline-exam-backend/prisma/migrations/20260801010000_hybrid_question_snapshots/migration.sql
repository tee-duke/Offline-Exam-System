PRAGMA foreign_keys=OFF;

CREATE TABLE "new_AttemptQuestion" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "attemptId" TEXT NOT NULL,
    "questionId" TEXT,
    "source" TEXT NOT NULL DEFAULT 'LOCAL',
    "externalSourceId" TEXT,
    "fingerprint" TEXT NOT NULL,
    "examinationCode" TEXT NOT NULL,
    "subjectCode" TEXT NOT NULL,
    "year" INTEGER,
    "section" TEXT,
    "position" INTEGER NOT NULL,
    "questionText" TEXT NOT NULL,
    "explanation" TEXT,
    "optionsSnapshot" JSONB NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "AttemptQuestion_attemptId_fkey" FOREIGN KEY ("attemptId") REFERENCES "Attempt" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "AttemptQuestion_questionId_fkey" FOREIGN KEY ("questionId") REFERENCES "Question" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "AttemptQuestion_source_check" CHECK ("source" IN ('LOCAL', 'SDASH'))
);

INSERT INTO "new_AttemptQuestion" (
    "id",
    "attemptId",
    "questionId",
    "source",
    "externalSourceId",
    "fingerprint",
    "examinationCode",
    "subjectCode",
    "year",
    "section",
    "position",
    "questionText",
    "explanation",
    "optionsSnapshot",
    "createdAt"
)
SELECT
    aq."id",
    aq."attemptId",
    aq."questionId",
    'LOCAL',
    NULL,
    'legacy:' || aq."id",
    e."code",
    s."code",
    q."year",
    NULL,
    aq."position",
    aq."questionText",
    aq."explanation",
    aq."optionsSnapshot",
    aq."createdAt"
FROM "AttemptQuestion" aq
JOIN "Attempt" a ON a."id" = aq."attemptId"
JOIN "Examination" e ON e."id" = a."examinationId"
JOIN "Subject" s ON s."id" = a."subjectId"
LEFT JOIN "Question" q ON q."id" = aq."questionId";

DROP TABLE "AttemptQuestion";
ALTER TABLE "new_AttemptQuestion" RENAME TO "AttemptQuestion";
CREATE UNIQUE INDEX "AttemptQuestion_attemptId_questionId_key" ON "AttemptQuestion"("attemptId", "questionId");
CREATE UNIQUE INDEX "AttemptQuestion_attemptId_position_key" ON "AttemptQuestion"("attemptId", "position");
CREATE UNIQUE INDEX "AttemptQuestion_attemptId_fingerprint_key" ON "AttemptQuestion"("attemptId", "fingerprint");
CREATE INDEX "AttemptQuestion_source_externalSourceId_idx" ON "AttemptQuestion"("source", "externalSourceId");

PRAGMA foreign_key_check;
PRAGMA foreign_keys=ON;
