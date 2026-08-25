#!/usr/bin/env bash
set -euo pipefail
test $# -eq 1 || { echo "Usage: $0 BACKUP.db"; exit 2; }
cd "$(dirname "$0")/.."

source_file="$(realpath "$1")"
test -f "$source_file" || { echo 'Backup not found.'; exit 1; }
command -v sqlite3 >/dev/null || { echo 'sqlite3 is required for offline emergency restore verification.'; exit 1; }
test "$(sqlite3 "$source_file" 'PRAGMA integrity_check;')" = 'ok' || { echo 'Backup failed SQLite integrity verification.'; exit 1; }
read -r -p 'Offline emergency restore replaces the database. Type RESTORE: ' answer
test "$answer" = RESTORE || exit 1

# Prefer POST /api/v1/system/backups/:id/restore. This script is for recovery when the API
# cannot start, so the service is stopped before any database file is replaced.
./scripts/backup.sh
./scripts/stop.sh
target="data/database/exam-system.db"
staged="${target}.restore.$$"
trap 'rm -f "$staged"' EXIT
cp -- "$source_file" "$staged"
sync "$staged"
rm -f "${target}-wal" "${target}-shm"
mv -f "$staged" "$target"
./scripts/start.sh
echo 'Offline emergency restore completed. Verify /api/v1/system/health before allowing clients to reconnect.'
