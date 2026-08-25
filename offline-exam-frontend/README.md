# Offline Examination System frontend

React and TypeScript interface for the local-network Offline Examination System. The application uses Vite, Tailwind CSS, React Router, TanStack Query, Zustand, Axios, and Lucide React. All runtime assets are bundled and the application makes no external internet requests.

For a Windows 10/11 classroom installation, use the repository-level [Windows deployment guide](../offline-exam-deployment/WINDOWS_SETUP.md). Docker Desktop builds and serves this frontend with the API, so Node.js and pnpm do not need to be installed separately on the server laptop.

The Sun/Moon button switches between light and dark mode. The preference is stored only in the current browser and defaults to the device colour-scheme preference on first use.

## Requirements

- Node.js 20
- pnpm 10
- The backend running on TCP port 5000 for local development

Install and run the development server:

```bash
cp .env.example .env
pnpm install
pnpm dev
```

`VITE_API_URL` defaults to `/api/v1`. In development, Vite proxies `/api` to `VITE_DEV_PROXY_TARGET`, which defaults to `http://127.0.0.1:5000`. In production the relative `/api/v1` path is required because NestJS serves both the API and built frontend from the same origin.

Useful validation commands:

```bash
pnpm typecheck
pnpm lint
pnpm build
```

The production build is written to `dist`. The repository Dockerfile builds the frontend and copies `dist` into the NestJS `public` directory. From the deployment directory:

```bash
docker compose build
docker compose up -d
```

## Routes

Student routes:

| Route | Purpose |
|---|---|
| `/` | Student login |
| `/student` | Dashboard and examination selection |
| `/student/exams/:id` | Subject selection and quiz setup |
| `/student/quiz/:id` | Active quiz session |
| `/student/results` | Result history |
| `/student/results/:id` | Result summary |
| `/student/results/:id/corrections` | Corrections |
| `/student/materials` | Published learning materials |
| `/student/materials/:id` | Learning-material detail |

Administrator routes:

| Route | Purpose |
|---|---|
| `/admin/login` | Administrator login |
| `/admin/change-password` | Required/default password change |
| `/admin` | Dashboard |
| `/admin/students` | Student management |
| `/admin/examinations` | Examination and subject-mapping management |
| `/admin/subjects` | Subject management |
| `/admin/topics` | Topic management |
| `/admin/questions` | Question management |
| `/admin/import` | Question CSV import |
| `/admin/materials` | Learning-material management |
| `/admin/results` | Result search, detail, and CSV export |
| `/admin/backups` | Backup creation, download, and restore |
| `/admin/settings` | System settings |
| `/admin/health` | Application health and LAN information |

The router also provides `/unauthorized`, `/server-unavailable`, and a not-found page. Protected routes bootstrap the current session through `GET /api/v1/auth/me`. Guest, student, administrator, and required-password-change guards then enforce role access.

## Authentication

The backend owns authentication. Login responses set an HTTP-only session cookie and every API request includes credentials. Tokens are never stored in local storage. Reloading the application verifies the cookie with `auth/me`; logout calls the backend before clearing the local display state. An administrator with a default password is redirected to the password-change route before other administrator pages are available.

## Main student flow

1. Log in with a registration number and optional PIN.
2. Choose an active examination and one of its active subject mappings.
3. Choose the supported question count and create an attempt.
4. Select answers; each selection is saved immediately to the backend.
5. Refreshing restores backend-confirmed answers. A failed save remains pending in memory and can be retried after the LAN connection returns.
6. Submit after all pending saves finish, then open the result, corrections, history, and published learning materials.

The browser never grades questions or receives correct answers before submission.

## Main administrator flow

Administrators can manage students, the examination catalogue, mappings, topics, questions, CSV imports, materials, and results. System pages expose supported settings, health and LAN information, and safe backup operations. Destructive or state-changing actions require explicit confirmation where appropriate. Scores, import validation, export content, backup operations, and health data remain backend-authoritative.

## LAN access

Open `http://SERVER-IP:5000` from devices on the same local network. Allow inbound TCP port 5000 on the server and disable router client/AP isolation when clients cannot reach one another. The health/network page reports the backend-detected LAN address and client URL. HTTPS is not configured by the school-project deployment, so production cookies are intentionally configured for the trusted local HTTP network.

## Known limitations

- Unsaved quiz selections are held only in memory; a refresh while the server is unreachable loses the unconfirmed selection.
- Catalogue selectors request at most 100 records per selection list.
- Learning-material content is plain text; there is no rich-text editor or remote-file integration.
- Network information does not render a QR code because no QR dependency is included.
- Backup restore should be exercised only against a disposable copy of the database.
- The initial JavaScript bundle is larger than Vite's default 500 kB warning threshold; route-level code splitting is not implemented.
