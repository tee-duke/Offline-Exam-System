#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
command -v docker >/dev/null || { echo 'Docker is required.'; exit 1; }
test -f .env || { cp .env.example .env; echo 'Edit .env, then run this script again.'; exit 1; }
mkdir -p data/{database,imports,exports,backups,logs}
docker compose build
docker compose up -d
./scripts/show-address.sh
