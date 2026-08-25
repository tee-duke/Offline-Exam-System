# Windows 10/11 Setup Guide

This guide installs the Offline Exam system on one Windows laptop and makes it available to browsers on the same private network. It deliberately uses Docker Desktop so the application runs with the same pinned Node.js, pnpm, OpenSSL, Prisma, and Linux libraries on Windows as it does during development.

## Highlighted setup path

| Step | Action | Finished when |
| --- | --- | --- |
| **1. Prepare Windows** | Update Windows, enable virtualization, and install/start Docker Desktop with WSL 2/Linux containers. | Docker Desktop says **Engine running**. |
| **2. Copy the workspace** | Put all three project folders under a short local path such as `C:\Offline-Exam`. | Backend, frontend, and deployment folders are siblings. |
| **3. Run setup** | Open Administrator PowerShell and run the three commands in section 3. | The script prints **Setup completed successfully**. |
| **4. Secure admin** | Log in with the generated credentials and change the initial password. | The administrator dashboard opens. |
| **5. Test the LAN** | Open the printed LAN address from another device. | Both server and client can load the application. |

## 1. One-time prerequisites

Use a 64-bit Windows 10/11 laptop with at least 8 GB RAM, 20 GB free space, hardware virtualization enabled in BIOS/UEFI, and an administrator account. Install current Windows updates first.

Install the current [Docker Desktop for Windows](https://docs.docker.com/desktop/setup/install/windows-install/) using the WSL 2 backend. Docker currently requires WSL 2.1.5 or newer and a supported Windows build; its official page lists the exact supported editions/builds. Start Docker Desktop and wait for **Engine running**. In its tray menu, the available action should say **Switch to Windows containers**—that confirms Linux containers are already active.

In Docker Desktop settings:

1. General → enable **Use the WSL 2 based engine** if the option is shown.
2. General → enable **Start Docker Desktop when you sign in**.
3. Give Docker at least 2 CPUs and 4 GB memory if resource controls are shown.

No separate Node.js, pnpm, Python, SQLite, PostgreSQL, Git, or Ubuntu installation is needed.

## 2. Prepare the files

Copy/extract the complete workspace so these sibling directories remain together:

```text
C:\Offline-Exam\
├── offline-exam-backend\
├── offline-exam-frontend\
└── offline-exam-deployment\
```

Prefer a short local path such as `C:\Offline-Exam`. Avoid OneDrive/Dropbox folders, network drives, USB drives, and `C:\Program Files`; syncing, removable storage, or restrictive permissions can interfere with SQLite and Docker bind mounts. Do not transfer development `node_modules`, `dist`, `.env`, or `offline-exam-deployment\data`; Docker rebuilds the dependencies and the Windows setup creates fresh configuration/data.

If Windows marks a downloaded ZIP as blocked, right-click the ZIP → Properties → **Unblock** before extracting it.

## 3. Install in fewer than five commands

Open **PowerShell as Administrator** and run exactly these three commands (change only the first path if you used another folder):

```powershell
cd C:\Offline-Exam\offline-exam-deployment
Set-ExecutionPolicy -Scope Process Bypass
.\scripts\setup-windows.ps1
```

The execution-policy change lasts only for this PowerShell window. The script will:

1. confirm Docker is running in Linux-container mode;
2. generate a 64-character JWT secret and strong initial admin password in `.env`;
3. create Windows persistence directories under `data\`;
4. validate Compose and build the pinned container image;
5. start the container, apply migrations, run the idempotent seed, and wait for health;
6. allow inbound TCP `5000` on Private networks and print usable addresses.

The first build requires internet and can take several minutes. If it is interrupted, run the third command again. Never post or email the generated `.env` or initial password.

If a copied `.env` contains placeholders and the database is still new/empty, safely regenerate it with:

```powershell
.\scripts\setup-windows.ps1 -ResetConfig
```

The script refuses `-ResetConfig` after a database exists because changing the seed password does not replace an existing administrator's password.

## 4. Verify the database and seed

Successful setup means `http://localhost:5000/api/v1/system/health` returns healthy and `data\database\exam-system.db` exists. This is the startup order inside the container:

```text
create/check SQLite file → prisma migrate deploy → idempotent seed → start API/frontend
```

The seed creates the configured administrator, WAEC/NECO/JAMB catalogue, supported subject mappings, starter topics, demo students `STU001` and `STU002`, and five JAMB Mathematics questions. It can run repeatedly without duplicating stable records and never overwrites an existing administrator password.

Optional diagnostics from the deployment directory:

```powershell
docker compose ps
docker compose logs --tail 100 exam
docker compose exec -T exam pnpm exec prisma migrate status
```

Log in at `http://localhost:5000/admin/login` with the printed credentials and immediately complete the forced password change. Then verify the catalogue/questions in the administrator interface. Student demo accounts have no PIN; use `STU001` or `STU002` only for a smoke test, then deactivate/remove demo access as appropriate for production use.

## 5. Connect classroom devices

The setup prints addresses such as `http://192.168.1.25:5000`. On a phone or second laptop connected to the same router/Wi-Fi, open that address. Turn off mobile data during the test so the phone definitely uses the LAN.

If another device cannot connect:

1. Confirm `http://localhost:5000` works on the server laptop.
2. In Windows Settings → Network & internet → the active connection, set **Network profile type** to **Private**.
3. Run setup once from an Administrator PowerShell so it can add the firewall rule.
4. Confirm both devices are on the same network and disable router **AP isolation/client isolation/guest isolation**.
5. Run `ipconfig` and use the active Wi-Fi/Ethernet adapter's IPv4 address, not a VPN, WSL, Bluetooth, or Docker address.
6. Disconnect VPN software temporarily and retest.

For a stable classroom URL, reserve the laptop's Wi-Fi/Ethernet MAC address in the router's DHCP settings. Do not configure router port forwarding. Prevent sleep while an exam is running: Windows Settings → System → Power & battery → Screen and sleep.

## 6. Start, stop, update, and inspect

From `offline-exam-deployment`:

```powershell
docker compose up -d
docker compose stop
docker compose restart
docker compose ps
docker compose logs --tail 100 exam
```

For an application update:

1. Create and download a verified backup from Admin → Backups.
2. Replace the source folders while preserving `offline-exam-deployment\.env` and `offline-exam-deployment\data`.
3. Run `.\scripts\setup-windows.ps1`; it rebuilds, starts, migrates, seeds, and health-checks.

Do not run `docker compose down -v`, `prisma migrate reset`, `prisma db push`, or manually edit/copy a live SQLite file.

## 7. Backups and recovery

Use Admin → Backups for routine operations. The API checkpoints SQLite WAL, creates a consistent snapshot, checks integrity, records metadata/checksum, and provides controlled restore with rollback protection. Download backups regularly and keep another copy on encrypted removable storage.

The older `.sh` emergency scripts are for a Linux host and must not be run from Windows PowerShell. If the API cannot start and an emergency Windows restore is required, do not overwrite database files while the container is running. Preserve the entire `.env` and `data` directory, collect `docker compose logs --tail 200 exam`, and perform recovery on a copy or with a reviewed Windows recovery procedure.

## 8. Offline and online question modes

Windows setup is offline-first:

```dotenv
ALOC_ENABLED=false
QUESTION_SOURCE_MODE=LOCAL_ONLY
```

This ensures loss of internet cannot block or slow an exam. To enable ALOC later, obtain a valid access token, back up the database, stop the service, set `ALOC_ENABLED=true`, add `ALOC_ACCESS_TOKEN=...`, and choose the intended source mode in `.env`; then run `docker compose up -d`. Never depend on online questions without a tested local fallback and never share the token.

## Troubleshooting

| Symptom | Resolution |
| --- | --- |
| `docker.exe` not found | Install Docker Desktop, close/reopen PowerShell, and retry. |
| Docker daemon/engine error | Start Docker Desktop and wait for **Engine running**. |
| Script reports Windows containers | Docker tray menu → **Switch to Linux containers**. |
| WSL error or Docker hangs | Run Windows Update, then `wsl --update` in Administrator PowerShell and restart Windows. |
| Port 5000 already allocated | Stop the other program/service using port 5000; keep this app on 5000 unless Compose and firewall settings are deliberately changed together. |
| Image build cannot download packages | Connect to internet, check proxy/antivirus settings, and rerun setup. The completed image works offline. |
| Container repeatedly restarts | Run `docker compose logs --tail 200 exam`; common causes are a malformed `.env`, unwritable/synced data folder, or damaged database. |
| Local works but phones do not | Use a Private network, check the TCP 5000 firewall rule, disable isolation/VPN, and use the active adapter IPv4 address. |
| Admin password in `.env` no longer works | After first seed/login, the database owns the changed password. Editing `.env` does not reset it. Restore a verified backup or use an approved recovery process. |

The application is intended only for a trusted school LAN and plain HTTP. Do not expose it to the public internet.
