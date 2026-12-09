# PulseWork AI

PulseWork AI is a project and workforce task manager with JWT bearer authentication, employee assignment, team-scoped task visibility, file storage, in-app notifications, and optional Gemini-assisted planning.

## Technology

- Node.js 22, Express 5 (ES modules)
- MongoDB with Mongoose
- Zod 4 validation, bcryptjs password hashing, HS256 JWT bearer tokens
- Winston + `winston-daily-rotate-file` logging
- React, Vite, Tailwind CSS frontend
- Cloudinary uploads and optional Gemini AI

## Features

- 15-minute bearer access tokens with rotating, seven-day refresh sessions, reuse detection, logout revocation, and immediate account disable/role-change enforcement.
- Email verification at registration, single-use 30-minute password resets, and seven-day team invitations with hashed tokens.
- New accounts require a password of at least 8 characters with uppercase and lowercase letters, a number, and a special character.
- Roles remain `user` and `admin`; new registrations are `user`.
- Registration links an existing employee by email or creates an inactive, pending employee record for review. Active linked employees are assignable without a second manual linking step.
- Teams have explicit `owner`, `manager`, and `member` roles. Adding an assignee never adds or removes team membership.
- Projects belong to teams; tasks can belong to a project and persist planner subtasks. Reviewed plans save through one transactional bulk-task endpoint.
- Team owners and managers can assign tasks. AI suggestions rank active team members by open and overdue workload; the AI provides explanations only and never assigns.
- Task states follow `Pending -> In Progress -> Completed`, with an optional team-configured `Review` step and support for reopening. State changes are audited; comments can notify mentioned task viewers.
- Task visibility is checked for API and real-time events. Existing `done` clients remain supported during transition.
- File uploads accept PNG/JPG/WEBP/PDF only, validate file signatures, and are limited to 5 MB. File and task-image downloads go through authenticated, ownership-scoped endpoints.
- In-app notifications cover assignment, unassignment, completion, reopening, comment mentions, due-soon and overdue events. Idempotent scheduled jobs scan due dates every five minutes and produce a daily digest.
- Socket.IO authenticates access tokens and emits task, notification, and comment events only to task viewers. The frontend refetches after reconnects and optimistically updates status with rollback on errors.
- The scheduler currently uses `node-cron` for a single API instance. Before running multiple API replicas, move scheduled work to BullMQ/Redis and configure a Socket.IO Redis adapter.
- Auth mail is sent through Resend; password reset, email verification, and invitation tokens are stored only as SHA-256 hashes.
- AI operations have a per-user daily quota and usage log. API rate limits use Redis when `REDIS_URL` is configured, and the in-memory store otherwise.
- Team and project insights report workload, overdue tasks, completion rate and on-time rate.
- AI task-description drafting and structured project/syllabus planning are optional. Plans are drafts until reviewed and saved.

## Install and configure

From this directory:

```bash
npm install
cp .env.example .env
```

Set values in `.env`:

| Variable | Purpose |
|---|---|
| `NODE_ENV` | Runtime environment (`development`, `test`, or `production`) |
| `PORT` | API listening port; defaults to `5000` |
| `MONGODB_URI` | Primary application database URI (local MongoDB or Atlas) |
| `MONGO_URI` | Fallback MongoDB URI used if `MONGODB_URI` is unset |
| `MONGODB_USERNAME` | Optional MongoDB username injected when the URI has no embedded credentials |
| `MONGODB_PASSWORD` | Optional MongoDB password paired with `MONGODB_USERNAME` |
| `MONGODB_TEST_URI` | Optional isolated test DB; database name must end in `_test` |
| `JWT_SECRET` | Random secret of at least 32 characters |
| `BCRYPT_COST` | bcrypt work factor; defaults to 12 and is clamped to at least 10 |
| `CORS_ORIGINS` | Comma-separated allowed frontend origins |
| `APP_URL` | Frontend origin used to build verification, reset, and invitation links |
| `RESEND_API_KEY` | Resend API key used by the backend for auth and invitation email |
| `EMAIL_FROM` | Verified sender address for Resend |
| `AUTH_COOKIE_SAME_SITE` | Refresh-cookie SameSite policy (`lax`, `strict`, or `none`; default `lax`) |
| `AUTH_COOKIE_SECURE` | Force Secure refresh cookies; production always enables Secure |
| `TRUST_PROXY` | Express proxy trust setting, such as `1` or `loopback`; set only for trusted proxies |
| `REDIS_URL` | Optional Redis URL for shared rate-limit storage |
| `AI_DAILY_QUOTA` | Maximum valid AI operations per user per UTC day; defaults to `50` |
| `CLOUDINARY_CLOUD_NAME` | Cloudinary cloud name |
| `CLOUDINARY_API_KEY` | Cloudinary API key |
| `CLOUDINARY_API_SECRET` | Cloudinary API secret |
| `AI_PROVIDER` | `gemini` (default) or `openai` |
| `GEMINI_API_KEY` | Gemini key, used only by the backend |
| `GEMINI_MODEL` | Gemini model; defaults to `gemini-2.5-flash` |
| `OPENAI_API_KEY` | OpenAI key, required when `AI_PROVIDER=openai` |
| `OPENAI_MODEL` | OpenAI model; defaults to `gpt-4o-mini` |
| `LOG_LEVEL` | Winston log level (`error`, `warn`, `info`, `http`, `debug`; defaults to `info` in production / `debug` otherwise) |
| `LOG_DIR` | Directory for daily rotating log files; defaults to `logs` |
| `LOG_RETENTION_DAYS` | Number of days to keep rotated logs; defaults to `14` |
| `LOG_TO_CONSOLE` | Set `true` or `false` to override console logging (default on in development) |

Never put credentials in the frontend or commit `.env`. Gemini was tested with mocked provider responses in the automated tests; no live Gemini request or key-validity check is claimed.

The backend validates environment values at startup. `MONGODB_URI` takes precedence if both `MONGODB_URI` and `MONGO_URI` are set; `MONGODB_USERNAME` and `MONGODB_PASSWORD` are applied only when the URI does not already contain credentials. Cloudinary variables must be configured together. Resend's API key and sender must also be configured together.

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
- `refreshtokens`: hashed rotating refresh tokens, family revocation and expiry
- `onetimeauthtokens`: hashed, expiring email-verification and password-reset tokens
- `teaminvitations`: hashed, expiring team invitations
- `aidailyusages` and `aiusagelogs`: UTC-day quota counters and per-request outcome records
- `employees`: workforce profile and optional `userId` link
- `teams`: explicit team roles and workflow/timezone settings
- `projects`: project metadata, team, creator and target date
- `tasks`: `createdBy -> User`, `assignedTo -> Employee`, `teamId -> Team`, optional `projectId -> Project`, subtasks and workflow timestamps
- `comments` and append-only `activitylogs`: task discussion and audit history
- `files`: upload metadata and owner
- `notifications`: user-scoped, event-key-deduplicated notifications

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

Registration and login retain the `{ "user": ..., "token": "..." }` response shape. Registration also emails a verification link; unverified accounts cannot use access tokens or log in. The signed HS256 access token is restricted to this API and client by issuer and audience claims, and expires after 15 minutes. Protected routes continue to authenticate only `Authorization: Bearer <token>`; they do not accept cookie authentication.

Login and accepted invitations also set an opaque seven-day refresh token in an HttpOnly cookie. The raw refresh token is never returned in JSON; MongoDB stores its SHA-256 hash. `POST /api/auth/refresh` rotates the token and returns the same `{ user, token }` session shape. Refresh requires the matching `pulsework_csrf` cookie and `X-CSRF-Token` header. Reuse of a rotated token revokes its whole token family. Logout revokes the bearer token and its refresh family. Separate logins receive unique families.

The backend checks current database role, active state, email verification, and token version on every access-token request. Password reset increments the token version and revokes refresh sessions. Use HTTPS in production; protect the frontend against XSS because its short-lived access token remains in local storage. For cross-site frontend/API deployments configure `AUTH_COOKIE_SAME_SITE=none`, `AUTH_COOKIE_SECURE=true`, and exact credentialed `CORS_ORIGINS`.

### Postman authentication demo

1. Send `POST {{baseUrl}}/auth/login` with a JSON body containing `email` and `password` (or register with `POST {{baseUrl}}/auth/register`).
2. Copy the `token` value from the JSON response.
3. For each protected request, open **Authorization**, choose **Bearer Token**, and paste the token. For example, `GET {{baseUrl}}/auth/me` should return **200**.
4. Send `POST {{baseUrl}}/auth/logout` with the same Bearer Token; expect **200**. Reuse that token on `GET {{baseUrl}}/auth/me` or another protected route; expect **401**. A new login issues a new token. Use a regular user token for `GET {{baseUrl}}/admin/users`: expect **403**. With an admin token, expect **200**.

Set `baseUrl` to `http://localhost:5000/api`. For protected routes send the bearer token; only the refresh endpoint uses cookies and its double-submit CSRF header.

| Method and path | Purpose |
|---|---|
| `POST /api/auth/register`, `POST /api/auth/login` | Register or sign in |
| `POST /api/auth/refresh` | Rotate refresh token (requires CSRF header and cookies) |
| `POST /api/auth/verify-email`, `POST /api/auth/verify-email/resend` | Verify or resend verification |
| `POST /api/auth/forgot-password`, `POST /api/auth/reset-password` | Request or consume a single-use password reset |
| `POST /api/auth/invitations/accept`, `POST /api/auth/invitations/accept-existing` | Accept an invitation with a new or existing account |
| `POST /api/auth/logout`, `GET /api/auth/me` | End session or get current user |
| `PUT /api/auth/profile-photo` | Update profile image |
| `GET /api/tasks?scope=mine\|created\|assigned\|team` | List tasks within user/team access; `team` is manager-only |
| `GET /api/tasks/:id` | Read a task only when creator, assignee, or authorized manager |
| `POST /api/tasks` | Create a task in an explicit team; assignment is restricted to team owners/managers |
| `PATCH /api/tasks/:id`, `DELETE /api/tasks/:id` | Update or remove an authorized task; assignees may update status |
| `GET /api/tasks/:id/comments`, `POST /api/tasks/:id/comments` | List or create comments; mentions must already be authorized task viewers |
| `GET /api/teams`, `GET /api/teams/:id` | List or view teams the caller belongs to |
| `POST /api/teams`, `PATCH /api/teams/:id` | Create a team or update its timezone and review setting |
| `POST /api/teams/:id/members`, `DELETE /api/teams/:id/members/:userId` | Add or remove active users (admin-managed) |
| `POST /api/teams/:id/invitations` | Invite a user by email with a team role |
| `GET /api/teams/:id/insights` | Manager-only team workload and completion insights |
| `POST /api/teams/assignee-suggestions` | Return deterministic workload ranking with AI-written explanations |
| `GET /api/projects`, `POST /api/projects` | List or create team projects |
| `GET /api/projects/:id/insights` | Manager-only project metrics |
| `POST /api/projects/:id/tasks/bulk` | Transactionally save reviewed tasks and subtasks |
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

### Real-time event catalog

Socket.IO clients authenticate the handshake with `auth.token` containing the same access token used by REST. The server joins the socket to `user:<id>` and current `team:<id>` rooms; task events are emitted to task viewers, not broadcast to team rooms.

| Event | Payload | Recipients |
|---|---|---|
| `task:created`, `task:updated` | `{ taskId, teamId, task }` | Task creator, current assignee, team owners/managers |
| `task:deleted` | `{ taskId, teamId, task }` | Same task-viewer audience |
| `notification:new` | Notification JSON | Notification recipient only |
| `comment:created` | `{ taskId, teamId, comment }` | Task creator, current assignee, team owners/managers |

### Permission matrix

| Route | Admin | User |
|---|---|---|
| Task list/create/update/delete | Allow across teams; assignment requires an active team member | Within team membership and task visibility; assignment requires owner/manager |
| All team tasks | Allow across teams | Allow for teams the caller owns/manages |
| Team creation and membership | Admin only | Deny (403) |
| Team settings and insights | Allow across teams | Owner/manager only |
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

Both backend (`Jest` + `mongodb-memory-server`) and frontend (`Jest` + React Testing Library) run via `npm test`. The `dbConfig` connectivity test runs only when `MONGODB_TEST_URI` points to a database ending in `_test`; otherwise it is skipped. Frontend checks:

```bash
npm --prefix ../PulseWork-Ai-Frontend test
npm --prefix ../PulseWork-Ai-Frontend run lint
npm --prefix ../PulseWork-Ai-Frontend run build
```

Task listing supports `page` (1-based), `limit` (1–100, default 50), `sortBy`, `sortOrder`, `search`, `status`, `priority`, `assignedTo`, `teamId`, and `projectId`. The existing `{ tasks }` response remains, with additive `pagination: { page, limit, total, totalPages }` metadata. Search is applied only after the caller's existing team and visibility scope.

## Deployment with Docker Compose

The Compose stack runs a single-node MongoDB replica set (required for transactions), Redis, the API, and the static frontend. From the repository root, copy `PulseWork-Ai-Backend/.env.example` to `.env`, set a fresh `JWT_SECRET` and any enabled provider credentials, then run:

```bash
docker compose up --build -d
docker compose ps
```

The frontend is served at `http://localhost:8080`; the API listens on port `5000`. Set `CORS_ORIGINS` and `APP_URL` to the public frontend origin before deployment. `TRUST_PROXY` should match only the trusted reverse-proxy topology. MongoDB data and Redis persistence use named volumes; back up MongoDB independently before upgrades or migrations. Cloudinary and email remain optional, but incomplete credential groups fail startup. Do not expose MongoDB or Redis ports publicly.

This deployment targets one API instance. Before scaling horizontally, move the cron scheduler to a distributed queue such as BullMQ and configure a Socket.IO Redis adapter; the rate-limit store already supports shared Redis.

### Architecture

```mermaid
flowchart LR
  Browser[React 19 / Vite] -->|HTTPS REST + Socket.IO| API[Express 5 API]
  API --> DB[(MongoDB / Mongoose)]
  API --> Redis[(Redis: shared rate limits)]
  API --> Jobs[node-cron: due alerts and digest]
  API --> AI[Gemini or OpenAI]
  API --> Mail[Resend]
  API --> Media[Cloudinary]
```

### Secret rotation runbook

1. Create a replacement secret in the provider or secret manager; never paste credentials into source control, tickets, or chat.
2. Update the deployment secret store and roll the API. Confirm `/api/health/ready`, authentication, mail, media, and AI integrations as applicable.
3. Rotate `JWT_SECRET` during a planned rollout: all existing access tokens become invalid. Refresh sessions can mint new access tokens after restart; if compromise is suspected, also revoke refresh-token families in the database using the approved incident procedure.
4. For a provider-key compromise, revoke the old key at that provider, deploy the replacement, and confirm the integration before closing the incident.
5. Record the rotation time and owner without recording the secret value. Keep backups encrypted and restrict access.

## Logging

PulseWork uses Winston (`config/logger.js`) with `winston-daily-rotate-file` in `LOG_DIR` (defaults to `logs/`):

- `logs/app-YYYY-MM-DD.log`: all logs at `LOG_LEVEL` and above, including HTTP requests, business events, errors, and security events.
- `logs/error-YYYY-MM-DD.log`: `error` entries with request ID, method, path, user ID (when authenticated), and stack trace.
- `logs/security-YYYY-MM-DD.log`: security events written by `logSecurityEvent` (failed logins, unauthorized access, forbidden actions, rate limits, and refresh-token reuse).
- `logs/exceptions-YYYY-MM-DD.log` & `logs/rejections-YYYY-MM-DD.log`: uncaught exceptions and unhandled promise rejections.

Logs are formatted as one JSON object per line (`timestamp`, `level`, `message`, and context fields). Sensitive values (`password`, `token`, `refreshToken`, `authorization`, `cookie`, `JWT_SECRET`, `GEMINI_API_KEY`, `CLOUDINARY_API_SECRET`, `MONGODB_URI`, and related credentials) are redacted before writing, and `/api/health` is skipped in HTTP request logs.

- **Rotation & retention**: files rotate daily (`maxSize: 20m`) and retain `LOG_RETENTION_DAYS` days (default `14`).
- **Console output**: colorized console logs print in development by default; set `LOG_TO_CONSOLE=true` or `false` to override.
- **Inspect today's logs**: `npm run logs:tail` (or `npm run logs:tail -- error` / `npm run logs:tail -- security`) prints the last 50 lines.
- **Never commit logs**: `logs/` and `*.log` are gitignored (only `logs/.gitkeep` is tracked).

## Repository layout

```text
config/       database, CORS, Cloudinary, permissions and security headers
controllers/  auth, task, employee, upload, AI and notification endpoints
middleware/   auth, authorization, validation, upload and errors
model/        User, Employee, Team, Task, File and Notification schemas
routes/       API route registration
services/     AI provider, Cloudinary storage, notifications and logs
scripts/      database checks and guarded migrations
test/         Jest unit, Socket.IO, logger, and MongoDB replica-set integration tests
validators/   Zod request and generated-output schemas
```
