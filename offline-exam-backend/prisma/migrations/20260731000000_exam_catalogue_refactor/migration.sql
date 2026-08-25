PRAGMA foreign_keys=OFF;

CREATE TABLE "new_ExaminationSubject" (
    "examinationId" TEXT NOT NULL,
    "subjectId" TEXT NOT NULL,
    "defaultQuestionCount" INTEGER NOT NULL DEFAULT 10,
    "minimumQuestionCount" INTEGER NOT NULL DEFAULT 1,
    "maximumQuestionCount" INTEGER NOT NULL DEFAULT 100,
    "secondsPerQuestion" INTEGER NOT NULL DEFAULT 60,
    "durationMinutes" INTEGER,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,

    PRIMARY KEY ("examinationId", "subjectId"),
    CONSTRAINT "ExaminationSubject_examinationId_fkey" FOREIGN KEY ("examinationId") REFERENCES "Examination" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "ExaminationSubject_subjectId_fkey" FOREIGN KEY ("subjectId") REFERENCES "Subject" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "ExaminationSubject_minimumQuestionCount_check" CHECK ("minimumQuestionCount" >= 1),
    CONSTRAINT "ExaminationSubject_maximumQuestionCount_check" CHECK ("maximumQuestionCount" >= "minimumQuestionCount" AND "maximumQuestionCount" <= 100),
    CONSTRAINT "ExaminationSubject_defaultQuestionCount_check" CHECK ("defaultQuestionCount" >= "minimumQuestionCount" AND "defaultQuestionCount" <= "maximumQuestionCount"),
    CONSTRAINT "ExaminationSubject_secondsPerQuestion_check" CHECK ("secondsPerQuestion" > 0),
    CONSTRAINT "ExaminationSubject_durationMinutes_check" CHECK ("durationMinutes" IS NULL OR "durationMinutes" > 0)
);

INSERT INTO "new_ExaminationSubject" (
    "examinationId",
    "subjectId",
    "defaultQuestionCount",
    "minimumQuestionCount",
    "maximumQuestionCount",
    "secondsPerQuestion",
    "durationMinutes",
    "isActive",
    "createdAt",
    "updatedAt"
)
SELECT
    "examinationId",
    "subjectId",
    CASE
        WHEN "defaultQuestionCount" < 1 THEN 1
        WHEN "defaultQuestionCount" > 100 THEN 100
        ELSE "defaultQuestionCount"
    END,
    1,
    100,
    60,
    CASE WHEN "durationMinutes" IS NULL OR "durationMinutes" > 0 THEN "durationMinutes" ELSE NULL END,
    "isActive",
    "createdAt",
    "updatedAt"
FROM "ExaminationSubject";

DROP TABLE "ExaminationSubject";
ALTER TABLE "new_ExaminationSubject" RENAME TO "ExaminationSubject";
CREATE INDEX "ExaminationSubject_subjectId_isActive_idx" ON "ExaminationSubject"("subjectId", "isActive");

ALTER TABLE "Attempt" ADD COLUMN "expiresAt" DATETIME;
CREATE INDEX "Attempt_status_expiresAt_idx" ON "Attempt"("status", "expiresAt");

UPDATE "ExaminationSubject"
SET "isActive" = false,
    "updatedAt" = CURRENT_TIMESTAMP
WHERE "examinationId" IN (
    SELECT "id"
    FROM "Examination"
    WHERE "code" IN ('BECE', 'COMMON_ENTRANCE')
);

UPDATE "Examination"
SET "isActive" = false,
    "updatedAt" = CURRENT_TIMESTAMP
WHERE "code" IN ('BECE', 'COMMON_ENTRANCE')
  AND (
      EXISTS (SELECT 1 FROM "Question" WHERE "Question"."examinationId" = "Examination"."id")
      OR EXISTS (SELECT 1 FROM "Attempt" WHERE "Attempt"."examinationId" = "Examination"."id")
  );

DELETE FROM "ExaminationSubject"
WHERE "examinationId" IN (
    SELECT "id"
    FROM "Examination"
    WHERE "code" IN ('BECE', 'COMMON_ENTRANCE')
      AND NOT EXISTS (SELECT 1 FROM "Question" WHERE "Question"."examinationId" = "Examination"."id")
      AND NOT EXISTS (SELECT 1 FROM "Attempt" WHERE "Attempt"."examinationId" = "Examination"."id")
);

DELETE FROM "Examination"
WHERE "code" IN ('BECE', 'COMMON_ENTRANCE')
  AND NOT EXISTS (SELECT 1 FROM "Question" WHERE "Question"."examinationId" = "Examination"."id")
  AND NOT EXISTS (SELECT 1 FROM "Attempt" WHERE "Attempt"."examinationId" = "Examination"."id");

PRAGMA foreign_key_check;
PRAGMA foreign_keys=ON;
