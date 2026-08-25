# Offline Exam Backend

NestJS REST API for the local-LAN Offline Exam system. It uses Prisma with SQLite, serves all API routes below `/api/v1`, and publishes Swagger UI at `/api/docs`. Production binds to `0.0.0.0:5000` unless validated configuration overrides it.

For a Windows 10/11 classroom installation, do not install these development dependencies individually. Use the repository-level [Windows deployment guide](../offline-exam-deployment/WINDOWS_SETUP.md), which builds the pinned environment and initializes the database in Docker Desktop.

## Requirements and installation

- Node.js 20
- pnpm 10.26
- A writable local directory for SQLite and application data

```sh
cp .env.example .env
pnpm install --frozen-lockfile
pnpm prisma:generate
pnpm migrate
pnpm seed
pnpm dev
```

Replace all credential placeholders before starting. Configuration is validated before NestJS initializes; missing required values, weak secrets/passwords, invalid ports/durations/origins, wildcard CORS, and invalid directory or size settings stop startup with a specific error. Secrets, cookies, authorization headers, PINs, passwords, and import tokens are redacted from structured logs.

## Configuration

| Variable | Required/default | Purpose |
| --- | --- | --- |
| `NODE_ENV` | `development` | `development`, `test`, or `production` |
| `HOST` | `0.0.0.0` | Listen hostname/IP |
| `PORT` | `5000` | Listen port, 1–65535 |
| `DATABASE_URL` | required | SQLite `file:` URL; relative paths resolve from `prisma/` |
| `JWT_SECRET` | required, 32+ chars | JWT signing secret |
| `JWT_EXPIRES_IN` | `8h` | JWT/cookie duration such as `30m`, `8h`, or `7d` |
| `COOKIE_SECURE` | `false` | Set `true` only when the LAN endpoint uses HTTPS |
| `DEFAULT_ADMIN_USERNAME` | required | Administrator created by the seed |
| `DEFAULT_ADMIN_PASSWORD` | required, 12+ chars | Initial administrator password |
| `DATA_DIRECTORY` | `./data` | Data root |
| `IMPORT_DIRECTORY` | `<data>/imports` | Import working files |
| `EXPORT_DIRECTORY` | `<data>/exports` | Generated exports |
| `BACKUP_DIRECTORY` | `<data>/backups` | SQLite backups |
| `MATERIAL_DIRECTORY` | `<data>/materials` | Learning material files |
| `LOG_DIRECTORY` | `<data>/logs` | Reserved persistent log directory; runtime logs use stdout |
| `MAX_UPLOAD_SIZE_MB` | `25` | Global JSON/form body limit |
| `MAX_QUESTION_IMPORT_SIZE_MB` | `10` | Question CSV limit |
| `CORS_ORIGINS` | `http://localhost:5173` | Comma-separated exact frontend origins; no `*` |
| `APP_VERSION` | `1.0.0` | Semantic application/API version |

Development additionally permits loopback frontend origins (`localhost` and `127.0.0.1`, any port). Production permits only configured origins and same-origin/non-browser requests. All configured directories are created and checked for read/write access before Prisma connects.

## Authentication and authorization

Authentication uses a signed JWT stored only in the `access_token` HTTP-only cookie. The frontend sends requests with credentials enabled and does not store JWTs in local storage. Cookies use `SameSite=Lax` and `Path=/`. For the normal local HTTP deployment, leave `COOKIE_SECURE=false`; when the server is deployed behind HTTPS, set `COOKIE_SECURE=true` and serve the frontend/API over HTTPS so browsers continue sending the cookie.

| Route | Access | Behaviour |
| --- | --- | --- |
| `POST /api/v1/auth/admin/login` | Public | Username/password login; returns a safe administrator profile and `mustChangePassword` |
| `POST /api/v1/auth/student/login` | Public | Registration number plus optional PIN; the PIN is required when the student has one configured |
| `GET /api/v1/auth/me` | Authenticated | Reloads the safe profile and current authorization state from the database |
| `POST /api/v1/auth/change-password` | Admin | Verifies and replaces the password, increments `sessionVersion`, and replaces the cookie |
| `POST /api/v1/auth/logout` | Public | Clears the shared authentication cookie |
| `POST /api/v1/auth/admin/logout` | Public compatibility alias | Clears the same cookie |

JWT claims contain only the account ID, server-assigned role, and the admin session version. Guards never trust a role supplied by the frontend: every request verifies the signature and expiry, reloads account activity from SQLite, and checks the administrator session version. An admin using the seeded password may access only session inspection, password change, and logout until the password is changed. Student-owned resources compare the authenticated student ID with the route resource ID; administrators may access them where the endpoint permits.

Admin passwords and configured student PINs are verified and stored with Argon2. Successful administrator login records `lastLoginAt` and an audit event. Password changes create an audit event without credential data. Responses and tokens never include password/PIN hashes.

Login throttling uses an in-memory key combining the client IP, login type, and normalized account identifier, so a shared school router IP does not place every user in one bucket. The window is five minutes: administrators receive 5 attempts per IP/account pair and students receive 12. Exceeding the limit returns HTTP 429 with `RATE_LIMIT_EXCEEDED`. Successful login clears that account-specific bucket. Restarting a single-process server clears the in-memory counters.

## Student management

Administrators manage student records through:

| Route | Behaviour |
| --- | --- |
| `POST /api/v1/students` | Create a student and optionally configure a 4–12 digit PIN |
| `GET /api/v1/students` | Search, filter, paginate, and stably sort safe student profiles |
| `GET /api/v1/students/:id` | Read a safe profile; students may read only their own |
| `PATCH /api/v1/students/:id` | Update registration number, name, class level, or a non-empty PIN |
| `PATCH /api/v1/students/:id/pin` | Explicit `SET` or `REMOVE` PIN operation |
| `PATCH /api/v1/students/:id/deactivate` | Deactivate without deleting attempts or results |
| `PATCH /api/v1/students/:id/activate` | Reactivate a student |
| `GET /api/v1/students/:id/results` | Paginated safe result summaries for an administrator or the owning student |

Registration numbers are trimmed, stripped of whitespace, uppercased, and uniquely stored. Duplicate normalized values return `REGISTRATION_NUMBER_EXISTS`. PINs are Argon2 hashes and never appear in API responses or audit metadata. An empty `pin` in the general update route is ignored; removing a PIN requires `{ "operation": "REMOVE" }` on the explicit PIN route. Activation state changes also use explicit routes, and there is intentionally no permanent-delete endpoint.

Student lists accept `page`, `pageSize` (maximum 100), `search`, `classLevel`, `isActive`, `sortBy`, and `sortDirection`. Result history accepts `page` and `pageSize`. For compatibility, both routes return arrays and publish pagination through `X-Page`, `X-Page-Size`, `X-Total-Count`, and `X-Total-Pages`, which are exposed through CORS. Result entries contain result values plus safe attempt, examination, and subject summaries; they do not embed student records.

Student create/update/PIN/activation operations create audit events without raw PIN values. Deactivation preserves historical attempts and results and invalidates the student’s authenticated access on the next request because account status is checked server-side.

## Database and migrations

The schema is at `prisma/schema.prisma`; migrations are immutable files under `prisma/migrations`. Normal deployment is:

```sh
pnpm prisma:validate
pnpm prisma:generate
pnpm migrate
```

`pnpm migrate` first creates the parent directory and an empty mode-`0600` SQLite file when the configured file does not exist, then runs `prisma migrate deploy`. This is required for a brand-new mounted volume because the deployed Prisma CLI does not create a missing SQLite file itself. It does not truncate or replace an existing database.

Create a migration during development after editing the schema:

```sh
pnpm exec prisma migrate dev --name describe_the_change
```

Never run `prisma migrate reset` or delete the production SQLite file. Back up the database before any upgrade. This repository previously had no migration history; `20260713000000_foundation` is the first complete baseline. A pre-existing database created with `db push` must not be pointed at this initial migration blindly: back it up, compare it with the schema, and baseline it with `prisma migrate resolve --applied 20260713000000_foundation` only when an operator has verified that its structure matches. Otherwise create a reviewed forward migration for that database.

At every application connection (including after restore), the backend explicitly applies and verifies:

```sql
PRAGMA foreign_keys = ON;
PRAGMA journal_mode = WAL;
PRAGMA busy_timeout = 5000;
```

Foreign-key enforcement and busy timeout are connection settings, so the code does not assume they persist automatically. Restore runs inside maintenance mode; normal endpoints receive a structured `503 MAINTENANCE_MODE` response while the health endpoint remains available.

## SQLite backups and restoration

The administrator-only backup API is rooted at `/api/v1/system/backups`: `POST /` creates a manual backup, `GET /` returns a bounded paginated metadata list, `GET /:id/download` downloads a metadata-referenced verified snapshot, and `POST /:id/restore` requires `{ "confirmation": "RESTORE" }`. Responses expose controlled filenames and metadata only, never filesystem paths. List pagination defaults to 25 and is capped at 100 records per request.

Backups use `PRAGMA wal_checkpoint(FULL)` followed by SQLite `VACUUM INTO`; the API never uses a plain live-file copy as its backup mechanism. Before metadata is committed, the snapshot is opened independently, `PRAGMA integrity_check` is run, essential application tables are verified, its SHA-256 checksum and size are calculated, and available disk space is checked with a safety reserve. Server-generated filenames include the backup type, UTC timestamp, and random suffix. Supported types are `MANUAL`, `STARTUP`, `DAILY`, `PRE_IMPORT`, and `PRE_RESTORE`; metadata includes creator, optional reason, and `VALID`/`INVALID`/`UNKNOWN` integrity state. A process lock rejects overlapping backup or restore operations with `BACKUP_OPERATION_IN_PROGRESS`.

A startup snapshot is attempted during application bootstrap. Daily scheduling uses the server's local timezone and the `backupScheduleEnabled`/`backupTime` settings; one daily snapshot is created per local calendar day. Retention preserves every manual and pre-restore snapshot, the latest three pre-import snapshots, the latest two startup snapshots, the seven newest daily snapshots, and one daily weekly anchor for each of the latest four ISO weeks. It never deletes the newest valid backup. Retention stages file deletion, deletes metadata, and restores the staged file if metadata deletion fails.

Restore first verifies metadata containment, file availability, checksum, SQLite integrity, and essential tables. It then enters maintenance mode, creates a protected pre-restore snapshot, checkpoints and disconnects Prisma, stages and atomically replaces the database, removes stale WAL/SHM files, reconnects, reapplies SQLite pragmas, and repeats integrity/table checks. Selected and pre-restore metadata are preserved across the restored database boundary. If post-copy verification fails, the service attempts to restore the pre-restore snapshot before leaving maintenance mode. Success and failure are audited; maintenance mode and the operation lock are always released in `finally` paths.

Routine operations should use the API. Deployment `backup.sh` and `restore.sh` are documented emergency/offline complements: the backup script also uses checkpoint plus `VACUUM INTO`, while the restore script requires host `sqlite3`, verifies the source, stops the service, creates an emergency snapshot, clears WAL/SHM files, and replaces the database atomically.

## System settings, health, network, and audit

`GET /api/v1/system/settings` and `PATCH /api/v1/system/settings` are administrator-only. PATCH is partial and accepts `schoolName`, `serverDisplayName`, `defaultQuizQuestionCount`, `showCorrectionsAfterSubmission`, `backupScheduleEnabled`, and `backupTime` (`HH:mm`). Values are stored under a fixed allowlist as canonical strings but returned as typed JSON: counts are numbers and flags are booleans. `localServerDisplayName` remains an input/output compatibility alias while storage uses `serverDisplayName`. No arbitrary setting keys—and therefore no passwords, JWT secrets, PINs, or credentials—can be stored through this API.

The typed settings service supplies the default question count when attempt creation omits `questionCount`, controls post-submission correction visibility, and drives the local-time daily backup scheduler. Settings changes audit only safe before/after values for changed keys. `GET /api/v1/system/public-settings` is public and exposes only `schoolName` and `serverDisplayName` for client branding.

`GET /api/v1/system/health` is public and safely reports overall/degraded status, application version, uptime seconds, database connectivity, data-directory write access, maintenance mode, current ISO time, and backup scheduler status/time/timezone/last-success/operation state. It does not expose configured paths, database URLs, hostnames, adapter identifiers, or secrets. `GET /api/v1/system/network` is administrator-only and returns only deduplicated, sorted, non-loopback IPv4 addresses with `http://ADDRESS:PORT` access URLs; loopback, link-local, unspecified, IPv6, MAC, and adapter details are excluded. An empty array is valid when no LAN address is available.

Audit rows record `actorType` (`ADMIN`, `STUDENT`, or `SYSTEM`), actor ID, action, entity type/ID, sanitized metadata, timestamp, and the request correlation ID when available. Existing `adminId` linkage remains for relational compatibility. Recursive sanitization redacts passwords, PINs, tokens, secrets, authorization/cookie/credential fields, hashes, raw CSV/file fields, buffers, circular structures, and oversized content before persistence. Admin login, password changes, student/catalogue/question/material mutations, imports, result exports, backup/restore, and settings changes all use the reusable audit infrastructure. There is no frontend audit page, so no audit-list endpoint is exposed; audit rows are retained with the SQLite database and its backup lifecycle until an explicit future retention policy is introduced.

## Seed data

```sh
pnpm seed
```

The seed is idempotent. It creates the configured administrator; WAEC, NECO, and JAMB; 23 subjects and their supported examination mappings; starter Mathematics and English topics; two students; and five published JAMB Mathematics questions. Re-running it updates stable reference names/activation without duplicating records. It does not overwrite an existing administrator password.

## Academic catalogue API

Authenticated students can read examinations, subjects, examination-subject mappings, and topics, but the database queries expose only active records (and only mappings whose parent examination and subject are active). Administrators can additionally search, filter by status, sort, and paginate. List payloads remain arrays for frontend compatibility; pagination metadata is returned in `X-Page`, `X-Page-Size`, `X-Total-Count`, and `X-Total-Pages` headers.

All catalogue mutations are administrator-only and audited. Codes are trimmed, normalized to uppercase, and have spaces/hyphens converted to underscores before the database uniqueness check. Examination-subject mappings require a positive `defaultQuestionCount` (maximum 200); optional duration is 1–1440 minutes. Duplicate mappings return `EXAMINATION_SUBJECT_EXISTS` rather than updating an existing row.

The catalogue uses activation/deactivation routes instead of permanent deletion for examinations, subjects, and topics. A subject, examination, or mapping used by an in-progress attempt cannot be deactivated/removed. Deleting a mapping with historical attempts safely deactivates it; only a mapping with no attempt history is physically removed. This preserves attempt/result history while allowing administrators to retire catalogue entries.

## Manual question management

Question management routes are administrator-only. `GET /api/v1/questions` supports search, pagination, stable sorting, and examination, subject, topic, difficulty, status, and year filters. The aggregate result count is returned in the standard pagination headers. Administrators can create, inspect, edit, publish, and archive questions; there is no permanent-delete route.

Manual drafts and published questions must both contain 2–10 non-empty options with exactly one correct answer. The server replaces submitted labels and positions with `A`, `B`, … and positions `1`, `2`, … in array order. Duplicate option text and normalized exact question duplicates within one examination/subject are rejected. Punctuation remains significant in question duplicate comparison.

Option replacement runs in a database transaction. Existing attempts are not rewritten: `AttemptQuestion` stores question text, explanation, and a complete option/correctness snapshot when the attempt starts. New attempts select only `PUBLISHED` questions; archived questions are therefore excluded. Student attempt responses strip snapshot correctness fields before serialization, while administrator question routes include correct-answer data. CSV import remains a separate workflow under `/api/v1/questions/import`.

## CSV question import

All question-import routes require an authenticated administrator. `GET /api/v1/questions/import/template` downloads `offline-exam-question-import-template.csv` as UTF-8 CSV with the required headers and one clearly marked sample row. The headers are `exam,subject,topic,year,difficulty,question,option_a,option_b,option_c,option_d,correct_option,explanation,source`.

`POST /api/v1/questions/import/preview` accepts one file in multipart field `file`; JSON CSV bodies are not accepted. The filename must end in `.csv`, the MIME type must be CSV, the data must be valid UTF-8, and `MAX_QUESTION_IMPORT_SIZE_MB` is enforced by both multipart handling and the import service. Imports are limited to 5,000 rows. Standard CSV quoting supports embedded commas and line breaks, and a UTF-8 BOM is normalized.

Preview resolves examinations and subjects by normalized code or name, resolves topics only within the chosen subject, verifies the examination-subject mapping, and applies the same normalized question/option rules as manual creation. It reports each record's CSV row number, normalized safe data, messages, and stable error codes. Exact normalized duplicates within the upload or existing examination/subject are reported. Preview inserts no questions; it stores only validated normalized rows in a hashed-token session bound to the administrator. Sessions expire after 15 minutes, and expired payloads are removed after a 24-hour cleanup window. Raw files, raw tokens, and file paths are neither persisted nor logged.

`POST /api/v1/questions/import/confirm` accepts `{ "token": "…" }`. It verifies session ownership, expiry, and unused status, creates a `PRE_IMPORT` SQLite backup, and atomically claims the one-time session. Catalogue, topic, question-shape, and duplicate checks run again inside the insertion transaction. Newly stale database duplicates are counted as skipped; other stale validation failures roll back all questions, options, session consumption, and confirmation audit data. Successful rows are published with normalized option labels/order, and the response reports `inserted`, `skipped`, and `failed`. Replaying a consumed token returns `IMPORT_SESSION_REPLAYED`.

## Quiz attempt lifecycle

`POST /api/v1/attempts`, `GET /api/v1/attempts/:id`, and `PUT /api/v1/attempts/:attemptId/answers/:questionId` require an authenticated active student. The server always uses the authenticated student ID; the creation body accepts only the examination, subject, and requested count. It verifies active examination/subject records and their active mapping before opening the attempt.

Creation filters to complete `PUBLISHED` questions, removes duplicate IDs, uses a Fisher–Yates shuffle backed by Node's cryptographic random source, and creates the attempt plus stable, sequential snapshots in one SQLite transaction. A repeated create request for the same student/examination/subject recovers the existing `IN_PROGRESS` attempt instead of creating another. The product permits simultaneous attempts in different subjects; no unused global “current attempt” endpoint is exposed.

Attempt retrieval is ownership-protected and returns questions ordered by their saved position. Each question contains safe option identifiers/text and an optional saved `{selectedOptionId, answeredAt}`. It does not return snapshot correctness, explanations, or grading corrections—even after submission—so browser refresh can safely recover quiz state.

Answer saves transactionally re-check attempt existence, ownership, `IN_PROGRESS` status, assigned-question membership, and option membership in the immutable snapshot. `StudentAnswer.attemptQuestionId` is unique and persistence uses an atomic upsert, so retries and simultaneous writes cannot create duplicate answer rows. A student may change an answer before submission; the last committed option wins and the response contains the server-confirmed save timestamp. SQLite WAL and the verified 5000ms busy timeout are supplemented with bounded Prisma transaction wait/timeout settings.

## Grading, corrections, and results

`POST /api/v1/attempts/:id/submit` is restricted to the authenticated attempt owner. Submission loads the immutable assigned-question snapshots and saved answers, verifies the attempt is complete and `IN_PROGRESS`, computes correctness without client input, updates saved-answer correctness, marks the attempt submitted, and creates its unique result in one transaction. There is no negative marking: `percentage = correctAnswers / totalQuestions * 100`. If result creation fails, answer and attempt changes roll back. A retry after a committed submission returns the existing result; the database also uniquely enforces one result per attempt.

`GET /api/v1/attempts/:id/corrections` is available to the owner only after `SUBMITTED` or `AUTO_SUBMITTED`. It honors `showCorrectionsAfterSubmission` (default `true`) and returns the historical question text, all ordered option snapshots, selected/correct answers, correctness, and the saved explanation. It never rebuilds corrections from subsequently edited questions.

`GET /api/v1/results` returns an array for frontend compatibility and pagination metadata in `X-Page`, `X-Page-Size`, `X-Total-Count`, and `X-Total-Pages`. Students are always scoped to their authenticated ID. Administrators can filter by student, examination, subject, and inclusive ISO-8601 date bounds, and can choose stable score/percentage/date sorting. `GET /api/v1/results/:id` applies the same ownership rule. `GET /api/v1/students/:studentId/results` remains the ownership-protected student-history route. Result responses contain safe student and catalogue summaries only.

Administrators can read real aggregates from `GET /api/v1/results/statistics` (`totalResults`, `averagePercentage`, and `submittedToday`).

### Result CSV export

`GET /api/v1/results/export` is administrator-only and accepts the same `studentId`, `examinationId`, `subjectId`, inclusive `from`, and inclusive `to` filters as the result list. Identifiers and ISO-8601 dates are validated, inverted ranges return `DATE_RANGE_INVALID`, and both list and export use the same result filter builder. Export order is stable: result creation time descending, followed by result ID descending.

The UTF-8 download is named `offline-exam-results-YYYY-MM-DD.csv` and contains registration number, student name, class level, examination, subject, score, total questions, percentage, correct/incorrect/unanswered totals, and attempt start/submission timestamps. CSV fields correctly preserve commas, quotes, and line breaks. Values beginning with `=`, `+`, `-`, `@`, tab, or carriage return receive an inert leading apostrophe before CSV quoting to protect spreadsheet users from formula execution.

Exports are intentionally bounded to 10,000 rows in memory. The query requests one additional row to detect overflow; it returns `RESULT_EXPORT_LIMIT_EXCEEDED` and asks the administrator to narrow filters instead of returning a silently truncated file. Each successful export records only the selected filters, row count, and limit in the audit log—never exported student rows.

## Learning materials

The MVP learning-material API is local plain text only. Administrators can create, edit, publish, and unpublish materials through `/api/v1/materials`; permanent deletion and archive routes are intentionally absent. Titles and content are bounded and normalized, and a selected topic must belong to the selected subject. Publishing additionally requires active catalogue parents and complete `TEXT` content. Every mutation is audited.

Students receive only published text materials under active subjects/topics and may filter by subject or topic. Administrators may additionally search title/content, filter publication status, and paginate with the standard `X-Page` and `X-Total-*` headers. Responses include safe subject/topic summaries and never return `filePath`.

File upload/download is not exposed in this MVP. `PDF`, remote URL, original-filename, and client path fields are rejected by strict DTO whitelisting; the existing database `filePath` column and `MATERIAL_DIRECTORY` are reserved for a future controlled local-file workflow. Until that workflow implements allowlisted MIME/extension checks, server-generated stored names, bounded multipart handling, and controlled downloads, legacy file-backed rows are not visible to students.

## API conventions and security

Success responses use:

```json
{"success":true,"message":"Request completed successfully.","data":{},"requestId":"…","timestamp":"…"}
```

Errors use:

```json
{"success":false,"message":"…","code":"VALIDATION_FAILED","errors":[],"requestId":"…","timestamp":"…"}
```

`X-Request-Id` is accepted only in a safe character format or generated, echoed in the response, attached to structured request/error logs, and included in response envelopes. Production 5xx responses never contain internal details or stack traces. Helmet, strict DTO whitelisting, disabled implicit conversion, bounded bodies, credentialed allowlist CORS, HTTP-only same-site cookies, and secret redaction are configured globally.

## Verification commands

```sh
pnpm install --frozen-lockfile
pnpm exec prisma format
DATABASE_URL=file:/tmp/offline-exam-audit/database/exam.db pnpm prisma:validate
pnpm prisma:generate
pnpm lint
pnpm typecheck
pnpm test --runInBand
pnpm test:e2e --runInBand
pnpm build
```

The E2E command needs the same validated environment variables as application startup and a migrated disposable database. A complete clean migration/seed rehearsal is:

```sh
export DATABASE_URL=file:/tmp/offline-exam-audit/database/exam.db
export DEFAULT_ADMIN_USERNAME=audit-admin
export DEFAULT_ADMIN_PASSWORD='replace-with-a-strong-disposable-password'
pnpm migrate
pnpm seed
pnpm seed
sqlite3 /tmp/offline-exam-audit/database/exam.db 'PRAGMA integrity_check;'
```

Do not point this rehearsal at the deployed database. Compare application table counts after both seed runs to verify idempotency. For a production-mode smoke start, load the validated variables from `.env`, override `DATABASE_URL` and all data directories to disposable locations, run `pnpm build && pnpm start`, then verify `GET /api/v1/system/health`, `/api/docs`, and a protected route such as `GET /api/v1/students` (which must return `401 AUTHENTICATION_REQUIRED` without a cookie).

Build the repository-level deployment image from the repository root:

```sh
docker build --target build -f offline-exam-backend/Dockerfile -t offline-exam-build .
docker build -f offline-exam-backend/Dockerfile -t offline-exam:1.0.0 .
```

The image installs OpenSSL for Prisma, copies the SQLite preparation script, runs migrations and the idempotent seed before starting `dist/main.js`, and serves the compiled frontend from `public/` alongside the API.
