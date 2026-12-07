# PulseWork AI

PulseWork AI is a project and workforce task manager with JWT bearer authentication, employee assignment, team-scoped task visibility, file storage, in-app notifications, and optional Gemini-assisted planning.

## Technology

- Node.js 22, Express 5 (ES modules)
- MongoDB with Mongoose
- Zod 4 validation, bcryptjs password hashing, HS256 JWT bearer tokens
- React, Vite, Tailwind CSS frontend
- Cloudinary uploads and optional Gemini AI

## Features

- Bearer-token login/register/logout, role checks, and immediate account disable/role-change enforcement.
- Roles remain `user` and `admin`; new registrations are `user`.
- Employee records can link to one existing User account. Only active employees linked to active accounts can receive tasks.
- Tasks reference Employee, User, and Team documents. Team membership is created from the manager and assigned employee; task IDs cannot grant access outside the caller's team and task ownership.
- Task states are `Pending`, `In Progress`, and `Completed`. Existing `done` clients remain supported during transition.
- File uploads accept PNG/JPG/WEBP/PDF only, validate file signatures, and are limited to 5 MB. File and task-image downloads go through authenticated, ownership-scoped endpoints.
- In-app notifications cover assignment, completion, deadlines within 24 hours, and overdue tasks. Deadline notifications are synchronized when the signed-in user opens notifications.
- AI task-description drafting and structured project/syllabus planning are optional. AI plans are validated and returned as drafts; users must select and save tasks through the regular task API.

## Install and configure

From this directory:

```bash
npm install
cp .env.example .env
```

Set values in `.env`:

| Variable | Purpose |
|---|---|
| `MONGODB_URI` | Application database (local MongoDB or Atlas) |
| `MONGODB_TEST_URI` | Optional isolated test DB; database name must end in `_test` |
| `JWT_SECRET` | Random secret of at least 32 characters |
| `BCRYPT_COST` | bcrypt work factor; defaults to 12 and is clamped to at least 10 |
| `CORS_ORIGINS` | Comma-separated allowed frontend origins |
| `CLOUDINARY_CLOUD_NAME` | Cloudinary cloud name |
| `CLOUDINARY_API_KEY` | Cloudinary API key |
| `CLOUDINARY_API_SECRET` | Cloudinary API secret |
| `AI_PROVIDER` | Currently `gemini` |
| `GEMINI_API_KEY` | Gemini key, used only by the backend |
| `GEMINI_MODEL` | Gemini model; defaults to `gemini-2.5-flash` |

Never put credentials in the frontend or commit `.env`. Gemini was tested with mocked provider responses in the automated tests; no live Gemini request or key-validity check is claimed.

## Start the apps

Backend, from `PulseWork-Ai-Backend`:

```bash
npm run dev
# http://localhost:5000/api/health
```

Frontend, from `PulseWork-Ai-Frontend`:

```bash
npm install
npm run dev
```

Set `VITE_API_URL` only when the backend is not at `http://<frontend-host>:5000/api`.

## Data model

MongoDB collections used by the application:

- `users`: login identity, role, active/disabled state
- `employees`: workforce profile and optional `userId` link
- `teams`: manager-owned team and explicit user membership
- `tasks`: `createdBy -> User`, `assignedTo -> Employee`, `teamId -> Team`
- `files`: upload metadata and owner
- `notifications`: user-scoped task events

The app does not reset or migrate data on startup. `npm run db:check` reads the configured database. Do not run `npm run db:reset -- --yes` against production.

## Safe task assignment migration

Back up the target database first. The migration defaults to a read-only dry run and prints unmatched or ambiguous employee-name assignments. It matches a legacy name only when exactly one employee has that name; otherwise it preserves the name in `legacyAssignedTo` and removes the unresolved assignment from the new reference field.

```bash
npm run db:migrate-task-assignments
npm run db:migrate-task-assignments -- --apply --confirm-database pulsework
```

Replace `pulsework` with the exact database name shown by the dry run. Apply mode stores original task assignment/status/team fields in `taskAssignmentMigrationBackups`.

Rollback restores those task fields (it intentionally retains migration-created teams so later application activity is not deleted):

```bash
npm run db:migrate-task-assignments -- --rollback --confirm-database pulsework
```

For unresolved assignments, link the employee to the correct account in Employee Management and reassign the task in its edit form.

## API overview

Registration and login return `{ "user": ..., "token": "..." }`. The signed HS256 access token expires after 15 minutes. Send it on every protected request as `Authorization: Bearer <token>`; the API does not authenticate from cookies. No CSRF token is needed because authentication is not cookie-based. The browser frontend stores the token in local storage, which is accessible to JavaScript; use HTTPS in production and protect the app against XSS.

The backend checks the user’s current database role and active status on each request, so role changes and account disabling take effect immediately. Logout revokes the presented access token by storing its SHA-256 fingerprint and expiration in MongoDB; revoked tokens are rejected by the shared authentication middleware. MongoDB’s TTL index automatically removes expired revocation records. Separate logins receive unique token IDs, so revoking one session does not revoke another.

### Postman authentication demo

1. Send `POST {{baseUrl}}/auth/login` with a JSON body containing `email` and `password` (or register with `POST {{baseUrl}}/auth/register`).
2. Copy the `token` value from the JSON response.
3. For each protected request, open **Authorization**, choose **Bearer Token**, and paste the token. For example, `GET {{baseUrl}}/auth/me` should return **200**.
4. Send `POST {{baseUrl}}/auth/logout` with the same Bearer Token; expect **200**. Reuse that token on `GET {{baseUrl}}/auth/me` or another protected route; expect **401**. A new login issues a new token. Use a regular user token for `GET {{baseUrl}}/admin/users`: expect **403**. With an admin token, expect **200**.

Set `baseUrl` to `http://localhost:5000/api`. Do not add a `Cookie` header or `x-csrf-token`.

| Method and path | Purpose |
|---|---|
| `POST /api/auth/register`, `POST /api/auth/login` | Register or sign in |
| `POST /api/auth/logout`, `GET /api/auth/me` | End session or get current user |
| `PUT /api/auth/profile-photo` | Update profile image |
| `GET /api/tasks?scope=mine\|created\|assigned\|team` | List tasks within user/team access; `team` is manager-only |
| `GET /api/tasks/:id` | Read a task only when creator, assignee, or authorized manager |
| `POST /api/tasks` | Create and assign a task to an active, linked employee |
| `PATCH /api/tasks/:id`, `DELETE /api/tasks/:id` | Update or remove an authorized task; assignees may update status |
| `GET /api/tasks/:id/image` | Authenticated task-image proxy |
| `GET /api/employees?q=&department=&status=` | Search/filter employees |
| `GET /api/employees/:id` | Employee details |
| `POST /api/employees`, `PATCH /api/employees/:id`, `DELETE /api/employees/:id` | Admin employee management; employees with task history are deactivated, not erased |
| `GET /api/admin/users` | Admin account list |
| `PATCH /api/admin/users/:id/role`, `PATCH /api/admin/users/:id/status` | Admin role and active-state management |
| `GET /api/uploads`, `POST /api/uploads` | List or upload the current user's files |
| `GET /api/uploads/:id/download`, `DELETE /api/uploads/:id` | Owner-only file download or deletion |
| `POST /api/ai/task-description` | Draft a task description |
| `POST /api/ai/project-plan` | Generate a validated plan; accepts a PDF `syllabus` field or text description |
| `GET /api/notifications`, `PATCH /api/notifications/:id/read` | User-scoped in-app notifications |

### Permission matrix

| Route | Admin | User |
|---|---|---|
| Task list/create/update/delete | Allow within own/member teams | Allow only created or assigned tasks |
| All team tasks | Allow for managed teams | Deny (403) |
| Employee list/details | Allow | Allow |
| Employee create/update/delete | Allow | Deny (403) |
| Admin users and role/status updates | Allow | Deny (403) |
| Own uploads and downloads | Allow | Allow |
| AI planning and description | Allow | Allow |
| Own notifications | Allow | Allow |

Unauthenticated, invalid, expired, disabled-account, or unknown-role requests return **401**. An authenticated user without a route permission receives **403**. For tasks outside a user's team or ownership, the API returns **404** to avoid disclosing that the task exists.

## Tests and checks

```bash
npm test
npm run db:migrate-task-assignments
```

The API tests use model/provider mocks and do not write to MongoDB. The connectivity test runs only when `MONGODB_TEST_URI` points to a database ending in `_test`; otherwise it is skipped. Frontend checks:

```bash
npm --prefix ../PulseWork-Ai-Frontend run lint
npm --prefix ../PulseWork-Ai-Frontend run build
```

## Repository layout

```text
config/       database, CORS, Cloudinary, permissions and security headers
controllers/  auth, task, employee, upload, AI and notification endpoints
middleware/   auth, authorization, validation, upload and errors
model/        User, Employee, Team, Task, File and Notification schemas
routes/       API route registration
services/     AI provider, Cloudinary storage, notifications and logs
scripts/      database checks and guarded migrations
test/         node:test API and DB-connectivity tests
validators/   Zod request and generated-output schemas
```
