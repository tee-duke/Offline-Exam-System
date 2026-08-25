# Offline Exam Deployment

This is the production deployment for a Windows 10/11 school laptop. Docker Desktop runs one Linux container containing the React frontend, NestJS API, Prisma migrations, database seed, and SQLite database. Browsers on the same LAN open port `5000`; Node.js, pnpm, Prisma, SQLite, and Ubuntu/WSL command-line knowledge are **not** required on the laptop.

For the complete first-install, networking, database, backup, update, and troubleshooting instructions, use [WINDOWS_SETUP.md](./WINDOWS_SETUP.md).

## Windows quick start (three commands)

> **STEP 1 — Prerequisite:** Install and start Docker Desktop using its WSL 2/Linux-container backend.
>
> **STEP 2 — Copy:** Extract the **entire** workspace to a normal local folder such as `C:\Offline-Exam` (not OneDrive).
>
> **STEP 3 — Install:** Open **PowerShell as Administrator** and run the three commands below.

```powershell
cd C:\Offline-Exam\offline-exam-deployment
Set-ExecutionPolicy -Scope Process Bypass
.\scripts\setup-windows.ps1
```

The setup script creates a secure `.env`, creates the persistent data folders, validates Docker/Compose, builds and starts the app, runs all database migrations and seed data, waits for the health endpoint, adds a Private-network Windows Firewall rule for TCP `5000`, and prints the local/LAN addresses plus the generated initial administrator password.

> **STEP 4 — First login:** Open `http://localhost:5000/admin/login`, use the generated credentials, and change the password when prompted.
>
> **STEP 5 — Classroom check:** Open the printed `http://LAN-IP:5000` address from a second device on the same private network.

The first image build needs internet access to download base images and package dependencies. After it has built, normal exams work without internet.

## Routine commands

Run these from `offline-exam-deployment` in PowerShell:

```powershell
docker compose up -d              # start
docker compose stop               # stop
docker compose restart            # restart
docker compose ps                 # status/health
docker compose logs --tail 100 exam
```

The database and operator files remain on Windows under `data\`. Container replacement does not delete them. Do not use `docker compose down -v`, delete `data\database`, or run Prisma reset commands on a live installation.

## Database initialization and seed

The container startup command always runs `pnpm migrate` and then the idempotent `pnpm seed` before starting the API. On a new laptop this creates `data\database\exam-system.db`, applies every migration, and seeds:

- the administrator configured in `.env`;
- WAEC, NECO, and JAMB;
- 23 subjects and their supported examination mappings;
- starter Mathematics and English topics;
- two demo students (`STU001` and `STU002`, no PIN);
- five published JAMB Mathematics sample questions.

Re-running setup or restarting is safe: migrations apply only when needed and stable seed records are not duplicated. The seed does not change an existing administrator password.

## Operational notes

- Keep Docker Desktop set to **Start Docker Desktop when you sign in**. Compose uses `restart: unless-stopped`, so the exam service returns automatically after Docker starts.
- Keep the Windows network profile **Private**, disable laptop sleep while serving an exam, and reserve the laptop's IP address in the router when possible.
- Use the administrator Backups screen for normal verified backups/restores. Copy downloaded backups to encrypted removable storage.
- Online ALOC questions are disabled by default (`QUESTION_SOURCE_MODE=LOCAL_ONLY`), removing an internet dependency during exams. See the setup guide before enabling them.
- Do not expose port `5000` to the public internet. This deployment is designed for a trusted local network.

Recommended server: 64-bit Windows 10/11, hardware virtualization enabled, 8 GB RAM or more, 20 GB free disk, Ethernet where possible, and a UPS.
