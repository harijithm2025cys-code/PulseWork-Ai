# PulseWork AI – Backend

Node.js + Express + MongoDB (Mongoose). Works with the PulseWork React frontend.

## 1. Setup
```bash
npm install
cp .env.example .env
```
Open `.env` and set:

| Key | Meaning |
|---|---|
| `MONGODB_URI` | MongoDB connection string (Atlas or local); legacy `MONGO_URI` is also supported |
| `JWT_SECRET` | long random text (32+ characters). Generate: `node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"` |
| `CORS_ORIGINS` | comma-separated frontend origins, default `http://localhost:5173`; legacy `CLIENT_URL` is also supported |
| `CLOUDINARY_CLOUD_NAME` | Cloudinary cloud name |
| `CLOUDINARY_API_KEY` | Cloudinary API key |
| `CLOUDINARY_API_SECRET` | Cloudinary API secret |

## 2. Run
```bash
npm run dev       # development, restarts on save  -> http://localhost:5000
npm start         # normal start
npm test          # tests (database test needs MongoDB running)
```
Check: open http://localhost:5000/api/health
Check MongoDB and Cloudinary connectivity: open http://localhost:5000/api/health/dependencies (returns HTTP 503 with each dependency's status if either is unavailable).

## 3. What it changes in your local MongoDB
- Uses **one database only**: the one named in `MONGODB_URI` (or `MONGO_URI`).
- Creates 4 collections on first save: `users`, `employees`, `tasks`, `files`.
- Adds unique indexes on the email fields and on `files.filename`.
- Never deletes anything by itself. `npm test` writes nothing.
- Keep this database name different from your other projects (for example the college employee project), because the `employees` collection and its unique email index could clash.
- New accounts have the `user` role. Public registration cannot grant `admin`.

Promote an existing account to admin, then have that person sign out and back in:
```bash
npm run user:set-role -- admin@example.com admin
```
Only an admin can manage user roles through the API. The final admin cannot be demoted.

## 4. Database commands
Start MongoDB in WSL:
```bash
sudo service mongod status
sudo service mongod start
```
Look at the data (no `mongosh` needed):
```bash
npm run db:check
```
Delete all PulseWork data and start fresh (asks for `--yes`, only touches this one database):
```bash
npm run db:reset              # shows what it would do
npm run db:reset -- --yes     # really deletes
```
If you prefer `mongosh`:
```bash
mongosh --eval "show dbs"
mongosh pulsework --eval "db.getCollectionNames()"
mongosh pulsework --eval "db.tasks.find().pretty()"
mongosh pulsework --eval "db.dropDatabase()"
```
Or open MongoDB Compass and connect to `mongodb://127.0.0.1:27017`.

New uploads are stored in Cloudinary; legacy local uploads remain in `/uploads`.
Task creation accepts an optional `image` field (PNG/JPG/WEBP, max 5 MB). Profile photos are uploaded to Cloudinary and returned as `user.avatarUrl`.

## 5. API
Login and registration set an HTTP-only `token` cookie; protected routes require that cookie. State-changing requests also require the `x-csrf-token` header matching the `csrfToken` cookie.

| Method and path | What it does | Login |
|---|---|---|
| POST `/api/auth/register` | create account and sign in | no |
| POST `/api/auth/login` | sign in | no |
| POST `/api/auth/logout` | clear the session cookies | yes |
| GET `/api/auth/me` | current user | yes |
| PUT `/api/auth/profile-photo` | upload/replace profile photo (form field `image`, PNG/JPG/WEBP, max 5 MB) | yes |
| GET, POST `/api/tasks` | list / create your tasks | yes |
| PATCH, DELETE `/api/tasks/:id` | edit or tick done / delete your tasks | yes |
| GET `/api/employees` | list employees | yes |
| POST `/api/employees` | add an employee | admin |
| PATCH, DELETE `/api/employees/:id` | edit / delete | admin |
| GET `/api/admin/users` | list accounts | admin |
| PATCH `/api/admin/users/:id/role` | assign `user` or `admin` | admin |
| GET, POST `/api/uploads` | list / upload (form field `file`) | yes |
| GET `/api/uploads/:id/download` | download | yes |
| DELETE `/api/uploads/:id` | delete | yes |

### Permission matrix

| Route permission | Admin | User |
|---|---|---|
| `GET /api/tasks`, `POST /api/tasks`, `PATCH /api/tasks/:id` | Allow | Allow |
| `DELETE /api/tasks/:id` | Allow | Allow |
| `GET /api/employees` | Allow | Allow |
| `POST /api/employees`, `PATCH /api/employees/:id`, `DELETE /api/employees/:id` | Allow | Deny (403) |
| `/api/admin/users` and `/api/admin/users/:id/role` | Allow | Deny (403) |
| `/api/uploads` and `/api/uploads/:id/*` | Allow | Allow |
| AI feature (`ai:use`) | Allow | Allow |

Unauthenticated requests, invalid sessions, and unknown roles receive **401**. An authenticated user who lacks a route permission receives **403**. Tasks are scoped to their creator; trying to update or delete another user's task returns **404**.

Example (register):
```bash
curl -X POST http://localhost:5000/api/auth/register \
  -H "Content-Type: application/json" \
  -d '{"name":"Hari","email":"hari@college.edu","password":"Secret123"}'
```

## 6. Folders
```
config/       cors, database, helmet
controllers/  the logic of each route
middleware/   authentication, role authorization, validation, upload, errors
model/        database shapes: User, employee, Task, File
routes/       URL -> controller
services/     shared Cloudinary storage helpers
validators/   Zod rules (same as the React forms)
scripts/      database checks/reset and role management
test/         tests
uploads/      saved files
```
Never commit `.env`. The `.gitignore` already excludes it.
