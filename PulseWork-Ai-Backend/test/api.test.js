// Tests that do NOT need a database: security, validation and error handling.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import jwt from "jsonwebtoken";
import { registerSchema } from "../validators/schemas.js";

process.env.JWT_SECRET = "test_secret_test_secret_test_secret_123";
process.env.CORS_ORIGINS = "http://localhost:5173";

const { default: app } = await import("../app.js");

let server, base, token;
before(async () => {
  await new Promise((r) => (server = app.listen(0, r)));
  base = `http://localhost:${server.address().port}`;
  token = jwt.sign({ id: "64b000000000000000000001", role: "user" }, process.env.JWT_SECRET, { expiresIn: "1h" });
});
after(() => server.close());

const call = (path, opts = {}) => fetch(base + path, opts);
const json = (body, auth = false) => ({
  method: "POST",
  headers: { "Content-Type": "application/json", ...(auth && { Authorization: `Bearer ${token}` }) },
  body: JSON.stringify(body),
});

test("health check works", async () => {
  const res = await call("/api/health");
  assert.equal(res.status, 200);
  assert.equal((await res.json()).status, "ok");
});

test("security headers are set (helmet)", async () => {
  const res = await call("/api/health");
  assert.ok(res.headers.get("x-content-type-options"));
});

test("unknown route gives 404 JSON", async () => {
  const res = await call("/api/nothing");
  assert.equal(res.status, 404);
});

test("tasks need a token (401)", async () => {
  assert.equal((await call("/api/tasks")).status, 401);
  assert.equal((await call("/api/employees")).status, 401);
  assert.equal((await call("/api/uploads")).status, 401);
});

test("a fake token is rejected (401)", async () => {
  const res = await call("/api/tasks", { headers: { Authorization: "Bearer abc.def.ghi" } });
  assert.equal(res.status, 401);
});

test("a token without a valid role is rejected (401)", async () => {
  const rolelessToken = jwt.sign({ id: "64b000000000000000000001" }, process.env.JWT_SECRET, { expiresIn: "1h" });
  const res = await call("/api/tasks", { headers: { Authorization: `Bearer ${rolelessToken}` } });
  assert.equal(res.status, 401);
});

test("public registration cannot assign the admin role", () => {
  const input = {
    name: "Regular User",
    email: "regular@example.com",
    password: "StrongPass123",
    role: "admin",
  };
  assert.equal(registerSchema.parse(input).role, undefined);
});

test("a user token cannot access admin user management (403)", async () => {
  const res = await call("/api/admin/users", { headers: { Authorization: `Bearer ${token}` } });
  assert.equal(res.status, 403);
});

test("a user token cannot create employees (403)", async () => {
  const res = await call("/api/employees", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
    body: JSON.stringify({ name: "New Employee", email: "new@example.com" }),
  });
  assert.equal(res.status, 403);
});

test("register rejects a weak password and bad email (400)", async () => {
  const res = await call("/api/auth/register", json({ name: "Hari", email: "abc", password: "weak" }));
  const body = await res.json();
  assert.equal(res.status, 400);
  assert.ok(body.errors.email);
  assert.ok(body.errors.password);
});

test("login rejects bad input (400)", async () => {
  const res = await call("/api/auth/login", json({ email: "nope", password: "1" }));
  assert.equal(res.status, 400);
});

test("create task rejects bad data (400) when logged in", async () => {
  const res = await call("/api/tasks", json({ title: "ab", description: "short", assignedTo: "", dueDate: "tomorrow" }, true));
  const body = await res.json();
  assert.equal(res.status, 400);
  assert.ok(body.errors.title && body.errors.description && body.errors.dueDate);
});

test("task image upload rejects a disallowed file type (400)", async () => {
  const form = new FormData();
  form.append("title", "Test task");
  form.append("description", "A test description long enough");
  form.append("assignedTo", "Teammate");
  form.append("priority", "Medium");
  form.append("dueDate", "2030-01-01");
  form.append("image", new Blob(["not an image"], { type: "application/x-sh" }), "bad.sh");
  const res = await call("/api/tasks", { method: "POST", headers: { Authorization: `Bearer ${token}` }, body: form });
  assert.equal(res.status, 400);
});

test("profile photo upload requires authentication", async () => {
  const res = await call("/api/auth/profile-photo", { method: "PUT", body: new FormData() });
  assert.equal(res.status, 401);
});

test("profile photo upload rejects a disallowed file type (400)", async () => {
  const form = new FormData();
  form.append("image", new Blob(["not an image"], { type: "application/x-sh" }), "bad.sh");
  const res = await call("/api/auth/profile-photo", {
    method: "PUT",
    headers: { Authorization: `Bearer ${token}` },
    body: form,
  });
  assert.equal(res.status, 400);
});

test("broken JSON gives 400, not a crash", async () => {
  const res = await call("/api/auth/login", { method: "POST", headers: { "Content-Type": "application/json" }, body: "{bad" });
  assert.equal(res.status, 400);
});

test("upload without a file gives 400", async () => {
  const res = await call("/api/uploads", { method: "POST", headers: { Authorization: `Bearer ${token}` }, body: new FormData() });
  assert.equal(res.status, 400);
});

test("upload of a disallowed file type gives 400", async () => {
  const form = new FormData();
  form.append("file", new Blob(["echo hi"], { type: "application/x-sh" }), "evil.sh");
  const res = await call("/api/uploads", { method: "POST", headers: { Authorization: `Bearer ${token}` }, body: form });
  assert.equal(res.status, 400);
});

test("CORS: unknown website is blocked (403)", async () => {
  const res = await call("/api/health", { headers: { Origin: "http://evil.example" } });
  assert.equal(res.status, 403);
});

test("CORS accepts the loopback IP alias for the configured frontend (200)", async () => {
  const res = await call("/api/health", { headers: { Origin: "http://127.0.0.1:5173" } });
  assert.equal(res.status, 200);
  assert.equal(res.headers.get("access-control-allow-origin"), "http://127.0.0.1:5173");
});
