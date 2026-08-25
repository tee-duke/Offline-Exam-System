INSERT OR IGNORE INTO "SystemSetting" ("key", "value", "createdAt", "updatedAt")
SELECT 'serverDisplayName', "value", "createdAt", "updatedAt"
FROM "SystemSetting"
WHERE "key" = 'localServerDisplayName';

DELETE FROM "SystemSetting" WHERE "key" = 'localServerDisplayName';
