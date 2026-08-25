#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
mkdir -p data/backups

filename="offline-exam-emergency-$(date +%Y%m%d-%H%M%S).db"
container_path="/app/data/backups/$filename"

# API-managed backups are preferred. This emergency script uses SQLite's snapshot operation
# and intentionally does not manufacture API metadata.
docker compose exec -T exam sh -c 'npx prisma db execute --stdin --schema prisma/schema.prisma' <<SQL
PRAGMA wal_checkpoint(FULL);
VACUUM INTO '$container_path';
SQL

docker compose exec -T -e BACKUP_DATABASE_URL="file:$container_path" exam node -e '
const { PrismaClient } = require("@prisma/client");
const db = new PrismaClient({ datasourceUrl: process.env.BACKUP_DATABASE_URL });
db.$queryRawUnsafe("PRAGMA integrity_check")
  .then(rows => { if (rows.length !== 1 || rows[0].integrity_check !== "ok") process.exitCode = 1; })
  .finally(() => db.$disconnect());
'

echo "Verified emergency backup created: data/backups/$filename"
echo 'This external snapshot is not registered in API metadata; use the authenticated API for routine backups.'
