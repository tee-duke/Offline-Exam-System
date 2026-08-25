# Offline Examination System

Offline-first examination software for one school server laptop and browsers on the same local network. The production package combines the React frontend, NestJS API, Prisma migrations/seed, and SQLite in a Docker container; application data persists outside the container.

## Install on Windows 10/11

The supported classroom deployment is Windows with Docker Desktop in Linux-container/WSL 2 mode. You do not need to install Node.js, pnpm, Prisma, SQLite, PostgreSQL, or Ubuntu on the laptop.

Start with the [deployment README](./offline-exam-deployment/README.md). The first installation is three PowerShell commands. The detailed [Windows setup guide](./offline-exam-deployment/WINDOWS_SETUP.md) covers prerequisites, automatic database migration/seeding, LAN access, Windows Firewall, backups, updates, offline operation, and troubleshooting.

Keep these directories together because the Docker build uses all three:

```text
Offline-Exam\
├── offline-exam-backend\
├── offline-exam-frontend\
└── offline-exam-deployment\
```

## Components

- `offline-exam-backend`: NestJS REST API, Prisma/SQLite schema, migrations, and idempotent seed.
- `offline-exam-frontend`: React/TypeScript browser application.
- `offline-exam-deployment`: Docker Compose production packaging, Windows automation, persistent data, and operator documentation.

The first image build requires internet to fetch pinned dependencies. Once built, the normal exam flow uses local data and works without internet. Online question providers are disabled in the Windows default configuration.
