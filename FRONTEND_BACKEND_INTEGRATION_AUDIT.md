# Frontend–Backend Integration Audit

Audit date: 2026-07-25

## Scope and source of truth

This audit compares the existing React application in `offline-exam-frontend` with the NestJS controllers, DTOs, services, guards, Prisma schema, environment validation, and response middleware in `offline-exam-backend`. Backend code is treated as authoritative. No mock API or replacement application was introduced.

The backend global prefix is **`/api/v1`**. Normal JSON successes are wrapped as:

```ts
type ApiSuccessEnvelope<T> = {
  success: true;
  message: string;
  data: T;
  requestId: string | null;
  timestamp: string;
};
```

Normal JSON errors are not nested under `data`:

```ts
type ApiErrorEnvelope = {
  success: false;
  message: string;
  code: string;
  errors: string[] | Record<string, unknown> | null;
  requestId: string | null;
  timestamp: string;
};
```

List endpoints return an array in `data`. Pagination is carried in `X-Page`, `X-Page-Size`, `X-Total-Count`, and `X-Total-Pages`, not inside the JSON body. CSV/SQLite downloads bypass the JSON response interceptor and return file bodies directly.

Authentication is an HTTP-only `access_token` cookie (`SameSite=Lax`, `Path=/`; `Secure` is configuration-dependent). The frontend must send credentials. The shared Axios instance uses `withCredentials: true`.

## Frontend route and page inventory

| Route | Page/component | Guard | Current purpose/status |
| --- | --- | --- | --- |
| `/` | `Login` | Guest | Student login |
| `/admin/login` | `Login admin` | Guest | Admin login |
| `/student` | `StudentDashboard` | Student | Active exams, recent results, public branding |
| `/student/exams/:id` | `ExamSetup` | Student | Exam details, mappings, attempt creation |
| `/student/quiz/:id` | `Quiz` | Student | Attempt recovery, answer saves, submission |
| `/student/results/:id` | `Result` | Student | Corrections and calculated summary |
| `/student/:id/results` | `History` | Student | Full student result history; no dashboard link currently exposes it |
| `/student/materials` | `Materials` | Student | Published text materials |
| `/admin` | `Admin` | Admin | Health summary and first page of results |
| `/admin/change-password` | `PasswordChange` | Admin | Required initial password replacement |
| `/admin/students` | `GenericAdmin` | Admin | Read-only first-page list |
| `/admin/examinations` | `GenericAdmin` | Admin | Read-only first-page list |
| `/admin/subjects` | `GenericAdmin` | Admin | Read-only first-page list |
| `/admin/questions` | `GenericAdmin` | Admin | Read-only first-page list |
| `/admin/materials` | `GenericAdmin` | Admin | Read-only first-page list |
| `/admin/import` | `ImportPage` | Admin | Template, preview, confirm; preview request is broken |
| `/admin/results` | `Results` | Admin | Read-only first-page list, client-only search, CSV export |
| `/admin/backups` | `Backups` | Admin | List, create, download, restore |
| `/admin/settings` | `SettingsPage` | Admin | Read and update settings |
| `/admin/health` | `HealthPage` | Admin | Public health plus admin LAN URLs |
| `/unauthorized` | `MessagePage` | None | Access-denied message |
| `/server-unavailable` | `MessagePage` | None | Server-unavailable message |
| `*` | `MessagePage` | None | Not found |

Session bootstrap wraps the guarded route tree and calls `GET /auth/me`. Admin default-password redirect behavior matches the backend password-change guard.

## Feature contract map

All endpoint paths below are relative to `/api/v1`. Unless marked public, an authentication cookie is required. “Admin” and “Student” mean the corresponding backend role/ownership guard applies.

### Authentication and session bootstrap

| Feature / frontend | Current call | Backend contract | Response `data` | Status / correction |
| --- | --- | --- | --- | --- |
| Admin login, `/admin/login` | `POST /auth/admin/login` with `{username,password}` | Public; both strings required, username trimmed, max 100/256 | `{id,username,role:'ADMIN',mustChangePassword,lastLoginAt}` | Integrated; credentials are sent by shared client |
| Student login, `/` | `POST /auth/student/login` with `{registrationNumber,pin?}` | Public; registration normalized; optional PIN max 128 | Safe student profile including `{id,registrationNumber,firstName,lastName,classLevel,isActive,name,role:'STUDENT'}` | Integrated |
| Bootstrap | `GET /auth/me` | Authenticated; allowed during required password change | Same safe role-specific profile | Integrated |
| Logout, top bar | `POST /auth/logout` | Public; no body; clears cookie | `{loggedOut:true}` | Integrated |
| Password change | `POST /auth/change-password` with `{currentPassword,newPassword}` | Admin; new password 12–256 chars and must include upper/lower/digit | `{changed:true,mustChangePassword:false}` | Integrated |

### Students

| Frontend page | Current call | Backend endpoint and input | Response `data` | Status / correction |
| --- | --- | --- | --- | --- |
| `/admin/students` | `GET /students` | Admin. Query: `page,pageSize,search,classLevel,isActive,sortBy,sortDirection` | Safe student array; pagination headers | Read-only first page works; create/edit/PIN/activation/pagination/filter UI missing |
| Student dashboard | `GET /students/:id/results?page=1&pageSize=5` | Admin or owning student; `page` 1+, `pageSize` 1–100 | Result summaries with attempt/exam/subject; pagination headers | Integrated, but ignores pagination headers |
| `/student/:id/results` | `GET /students/:id/results` | Same as above | Same | Integrated; extracts ID from global `location` instead of router params and has no loading/error state |
| None | None | `POST /students` body `{registrationNumber,firstName,lastName,classLevel,pin?,isActive?}` | Safe student plus `pinConfigured` | Backend not consumed |
| None | None | `GET /students/:id` | Safe profile | Backend not consumed |
| None | None | `PATCH /students/:id` partial create fields except `isActive` | Updated safe profile | Backend not consumed |
| None | None | `PATCH /students/:id/pin` body `{operation:'SET'|'REMOVE',pin?}` | Updated safe profile | Backend not consumed |
| None | None | `PATCH /students/:id/activate` or `/deactivate`, no body | Updated safe profile | Backend not consumed |

### Examinations, subjects, mappings, and topics

Catalogue list query fields are `page` (default 1), `pageSize` (default 25, max 100), `search`, `isActive`, `sortBy: name|code|createdAt`, and `sortDirection: asc|desc`. Students receive active records only.

| Feature / frontend | Current call | Correct backend contract | Status / correction |
| --- | --- | --- | --- |
| Student exam list | `GET /examinations` | Authenticated list; examination array + pagination headers | Integrated; only first 25 visible |
| Exam setup detail | `GET /examinations/:id` | Authenticated; students can see active record only | Integrated |
| Exam setup mappings | `GET /examinations/:examId/subjects` | Authenticated; mapping array with nested `subject` + pagination headers | Integrated; only first 25 visible |
| Admin examinations | `GET /examinations` | Admin list | Read-only generic list only |
| Admin subjects | `GET /subjects` | Admin list | Read-only generic list only |
| None | None | `POST /examinations` or `/subjects`: `{code,name,description?,isActive?}` | Missing create pages/forms |
| None | None | `PATCH /examinations/:id` or `/subjects/:id`: partial `{code,name,description}` | Missing edit pages/forms |
| None | None | `PATCH /examinations/:id/(deactivate|activate)` and subject equivalents | Missing activation actions |
| None | None | `POST /examinations/:examId/subjects`: `{subjectId,defaultQuestionCount?,durationMinutes?,isActive?}` | No mapping-management page |
| None | None | `PATCH /examinations/:examId/subjects/:subjectId`: partial mapping fields | No mapping-management page |
| None | None | `DELETE /examinations/:examId/subjects/:subjectId` | No mapping removal/deactivation action |
| None | None | `GET /subjects/:id`; `GET /subjects/:subjectId/topics` | No subject detail/topic list page |
| None | None | `POST /subjects/:subjectId/topics`: `{name,description?,isActive?}` | No topic create UI |
| None | None | `PATCH /topics/:id`; `PATCH /topics/:id/(activate|deactivate)` | No topic edit/activation UI or `/admin/topics` route |

### Questions and CSV imports

| Frontend page | Current call | Correct backend contract | Response `data` | Status / correction |
| --- | --- | --- | --- | --- |
| `/admin/questions` | `GET /questions` | Admin. Query supports pagination, search, catalogue IDs, topic, difficulty, status, year, sorting | Questions with options (including `isCorrect`) and catalogue summaries | Read-only first page only |
| Import template | browser link to `/questions/import/template` | Admin `GET`; direct UTF-8 CSV file | CSV file | Integrated; link now uses shared API base |
| Import preview | `POST /questions/import/preview` with JSON `{csv: string}` | Admin `multipart/form-data` with one binary CSV in field **`file`** | `{sessionId,token,expiresAt,validCount,invalidCount,validRows,invalidRows,warnings}` | **Broken**: backend rejects JSON with `IMPORT_FILE_REQUIRED`; use `FormData` and append the selected `File` as `file` |
| Import confirm | `POST /questions/import/confirm` with `{token}` | Admin; 64-hex one-time token | `{inserted,skipped,failed}` | Contract matches, but unreachable through UI until preview is fixed |
| None | None | `POST /questions` with examination/subject/topic, text, 2–10 options with exactly one correct, explanation/year/difficulty/status/source | Full question | Missing create form |
| None | None | `GET /questions/:id`; `PATCH /questions/:id`; `PATCH /questions/:id/publish`; `PATCH /questions/:id/archive` | Full question | Missing detail/edit/status actions |

### Quiz attempts, answer saving, submission, and corrections

| Frontend page | Current call | Backend contract | Response `data` | Status / correction |
| --- | --- | --- | --- | --- |
| Exam setup | `POST /attempts` with `{examinationId,subjectId,questionCount}` | Student; IDs required, count optional integer 1–100 | Safe attempt snapshot | Integrated |
| Quiz recovery | `GET /attempts/:id` | Owning student | Safe attempt with ordered question snapshots and saved answers | Integrated |
| Answer save | `PUT /attempts/:attemptId/answers/:questionId` with `{selectedOptionId}` | Owning student; `questionId` is the original question ID assigned to attempt | `{selectedOptionId,answeredAt}` | Endpoint/body correct, but UI stores restored answers by attempt-question `id` and new selections by original `questionId`; radio checked state and answered count therefore become inconsistent after a click |
| Submission | `POST /attempts/:id/submit`, no body | Owning student | Full result record | Integrated; frontend discards returned result and fetches corrections |
| Result/corrections | `GET /attempts/:id/corrections` | Owning student after submission; can return 403 when corrections disabled | Correction array with options, selected/correct IDs/text, correctness, explanation | Contract matches; page has no loading/error/disabled-corrections state and calculates the score from corrections rather than the submission result |

The save queue and retry behavior otherwise uses server-confirmed saves and blocks submission while local saves are unresolved. The key mismatch is a frontend state bug, not a backend endpoint issue.

### Results and exports

| Frontend page | Current call | Backend contract | Status / correction |
| --- | --- | --- | --- |
| Admin dashboard/results | `GET /results` | Authenticated. Query: pagination, student/examination/subject IDs, inclusive ISO `from`/`to`, `sortBy`, `sortDirection`; students are server-scoped | First page works; “Recorded Results” is only current page length, not total; search is client-side over first 25; pagination/filter headers ignored |
| CSV export | `GET /results/export` as blob | Admin; optional `studentId,examinationId,subjectId,from,to`; direct CSV | Integrated via credentialed Axios; UI filters are not forwarded |
| None | None | `GET /results/statistics` (admin) -> `{totalResults,averagePercentage,submittedToday}` | Backend not consumed; should supply dashboard totals |
| None | None | `GET /results/:id` (admin or owning student) -> full safe result | Backend not consumed; no result-detail route |

### Materials

| Frontend page | Current call | Backend contract | Status / correction |
| --- | --- | --- | --- |
| Student/admin materials | `GET /materials` | Authenticated; query supports pagination/search/subject/topic/publication/sort; students get published active text only | Student rendering works; admin is read-only generic list; both ignore pagination |
| None | None | `POST /materials`: `{subjectId,topicId?,title,contentType?:'TEXT',content,isPublished?}` | Missing admin create form |
| None | None | `GET /materials/:id`; `PATCH /materials/:id`; `PATCH /materials/:id/publish`; `PATCH /materials/:id/unpublish` | Missing detail/edit/status actions |

The backend intentionally has no file-upload/download or delete endpoint for materials.

### Backups

| Frontend page | Current call | Backend contract | Status / correction |
| --- | --- | --- | --- |
| List | `GET /system/backups` | Admin; `page,pageSize`; safe metadata array + pagination headers | Integrated; ignores pagination and errors |
| Create | `POST /system/backups`, no body | Admin; optional `{reason}` | Integrated |
| Download | direct `GET /system/backups/:id/download` | Admin cookie; direct SQLite file | Integrated; link now uses shared development/production API base |
| Restore | `POST /system/backups/:id/restore` with `{confirmation:'RESTORE'}` | Admin | Integrated; UI reloads after success but does not surface errors |

### Settings, health, and network

| Frontend page | Current call | Backend contract | Status / correction |
| --- | --- | --- | --- |
| Student branding | `GET /system/public-settings` | Public | `{schoolName,serverDisplayName}` | Integrated |
| Settings read | `GET /system/settings` | Admin | `{schoolName,serverDisplayName,localServerDisplayName,defaultQuizQuestionCount:number,showCorrectionsAfterSubmission:boolean,backupScheduleEnabled:boolean,backupTime}` | Works at runtime through coercion, but frontend incorrectly declares number/booleans as strings |
| Settings update | `PATCH /system/settings` | Admin; partial typed fields; at least one required | Frontend sends all fields and converts count/flags; uses supported compatibility alias `localServerDisplayName`; should eventually use typed `serverDisplayName` and dirty fields only |
| Health | `GET /system/health` | Public | Status/version/uptime/database/writability/maintenance/current time/backup scheduler | Integrated; frontend omits current time and scheduler details |
| Network | `GET /system/network` | Admin | `Array<{address,url}>` | Integrated |

## Missing frontend pages and unconsumed backend capability

The following backend capability has no complete frontend workflow:

- Student create/edit, PIN management, and activation.
- Examination and subject create/edit/activation.
- Examination-subject mapping administration.
- Topic list/create/edit/activation and an `/admin/topics` route.
- Question create/detail/edit/publish/archive.
- Result statistics, result detail, server-side result filters, and pagination.
- Material create/detail/edit/publish/unpublish.
- Pagination controls for every paginated list.

The backend has no audit-list endpoint, so an audit-log frontend page cannot be implemented against the current contract. It also intentionally has no permanent delete for students/catalogue items/questions/materials and no material file transfer API.

## Non-functional, misleading, or incomplete UI controls

- Import “Preview import” calls the wrong content type/body and always fails against the actual backend.
- The import drop zone says “or drag and drop” but has no explicit drag/drop handling or state feedback beyond native browser behavior.
- Admin catalogue pages expose no create, edit, activate/deactivate, publish/archive, mapping, PIN, or pagination actions despite the backend supporting them.
- Admin results search filters only the first returned page; clearing after an error does not retry the request.
- “Recorded Results” on the admin dashboard is the length of the first page, not the aggregate result count.
- Full student history has a route but no visible link from the dashboard.
- Corrections initially render an empty `0 / 0` result while loading and do not render backend errors (including corrections-disabled).
- Backup/import/settings mutations generally lack visible API error feedback.

No empty click handlers were found. Disabled controls in quiz navigation, submission, file import, dialogs, and pagination are conditional rather than permanently disabled.

## Mock, hardcoded, placeholder, and remote-service findings

- No mock backend, fake API layer, runtime CDN, remote font, or remote image dependency was found.
- No frontend `fetch()` calls, `console.log`, `FIXME`, or executable `TODO` markers were found in production source.
- `localhost:5000` occurs only as the Vite development proxy target. Production remains same-origin at `/api/v1`.
- Page data comes from the backend; no hardcoded record arrays were found. Static navigation definitions and copy are not backend data.
- Several pages use narrow inline TypeScript shapes rather than shared backend-derived response types. Shared envelope/error/pagination types were added in `src/lib/api-types.ts`; feature-domain types should be centralized as each real page is implemented.
- A stale comment in `AdminSidebar.tsx` says questions are not routed even though `/admin/questions` exists.
- The README describes more complete admin CRUD and quiz behavior than the current frontend actually provides.

## Foundational API corrections made in this audit

- Kept `/api/v1` as the production-only base regardless of build-time development overrides.
- Kept optional `VITE_API_URL` for development/LAN use and normalized trailing slashes.
- Confirmed and retained `withCredentials: true` for cookie authentication.
- Added backend-accurate shared success, error, error-detail, and pagination types.
- Corrected error extraction to read `message`, `code`, `errors`, and `requestId` from the backend’s top-level error envelope; retained limited legacy nested compatibility.
- Switched Axios detection to `axios.isAxiosError`, which is safer across bundled module boundaries.
- Added `api.getPage()` to normalize the backend’s pagination headers for subsequent page implementations.
- Added `api.url()` and routed backup/template direct downloads through it, so they honor the development API base and production `/api/v1` path.

No duplicate API client exists: `src/lib/api.ts` is the sole production Axios client. No client was removed.

## Recommended implementation order

1. Correct the CSV preview request to multipart `FormData`, correct quiz answer-state keys, and render corrections loading/errors.
2. Replace generic admin pages with students and catalogue CRUD, including mappings and topics.
3. Add question create/edit/publish/archive workflows.
4. Add server-driven pagination/filtering and result statistics/detail.
5. Add material administration and consistent mutation error/success feedback.
