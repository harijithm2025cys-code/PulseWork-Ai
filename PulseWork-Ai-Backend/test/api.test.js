// Tests that do NOT need a database: security, validation and error handling.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import jwt from "jsonwebtoken";
import bcrypt from "bcryptjs";
import User from "../model/User.js";
import Task from "../model/Task.js";
import { registerSchema } from "../validators/schemas.js";

process.env.JWT_SECRET = "test_secret_test_secret_test_secret_123";
process.env.CORS_ORIGINS = "http://localhost:5173";

const { default: app } = await import("../app.js");

let server, base, token;
const csrfToken = "csrf-test-token";
before(async () => {
  await new Promise((r) => (server = app.listen(0, r)));
  base = `http://localhost:${server.address().port}`;
  token = jwt.sign({ sub: "64b000000000000000000001", role: "user" }, process.env.JWT_SECRET, { expiresIn: "1h" });
});
after(() => server.close());

const call = (path, opts = {}) => fetch(base + path, opts);
const json = (body, auth = false) => ({
  method: "POST",
  headers: {
    "Content-Type": "application/json",
    ...(auth && { Cookie: `token=${token}; csrfToken=${csrfToken}`, "x-csrf-token": csrfToken }),
  },
  body: JSON.stringify(body),
});
const authHeaders = (csrf = false) => ({
  Cookie: `token=${token}${csrf ? `; csrfToken=${csrfToken}` : ""}`,
  ...(csrf && { "x-csrf-token": csrfToken }),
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

test("no cookie gives 401", async () => {
  const res = await call("/api/tasks");
  assert.equal(res.status, 401);
  const bearerOnly = await call("/api/tasks", { headers: { Authorization: `Bearer ${token}` } });
  assert.equal(bearerOnly.status, 401);
});

test("an expired token gives 401", async () => {
  const expiredToken = jwt.sign({ sub: "64b000000000000000000001", role: "user" }, process.env.JWT_SECRET, { expiresIn: -1 });
  const res = await call("/api/tasks", { headers: { Cookie: `token=${expiredToken}` } });
  assert.equal(res.status, 401);
});

test("a token signed with a different algorithm gives 401", async () => {
  const differentAlgorithmToken = jwt.sign(
    { sub: "64b000000000000000000001", role: "user" },
    process.env.JWT_SECRET,
    { algorithm: "HS384", expiresIn: "1h" }
  );
  const res = await call("/api/tasks", { headers: { Cookie: `token=${differentAlgorithmToken}` } });
  assert.equal(res.status, 401);
});

test("a token signed with none gives 401", async () => {
  const noneToken = jwt.sign({ sub: "64b000000000000000000001", role: "user" }, null, { algorithm: "none", expiresIn: "1h" });
  const res = await call("/api/tasks", { headers: { Cookie: `token=${noneToken}` } });
  assert.equal(res.status, 401);
});

test("a token without a valid role or subject is rejected (401)", async () => {
  const rolelessToken = jwt.sign({ id: "64b000000000000000000001" }, process.env.JWT_SECRET, { expiresIn: "1h" });
  const res = await call("/api/tasks", { headers: { Cookie: `token=${rolelessToken}` } });
  assert.equal(res.status, 401);
});

test("a token with an unknown role gets 401", async () => {
  const unknownRoleToken = jwt.sign(
    { sub: "64b000000000000000000001", role: "owner" },
    process.env.JWT_SECRET,
    { expiresIn: "1h" }
  );
  const res = await call("/api/admin/users", { headers: { Cookie: `token=${unknownRoleToken}` } });
  assert.equal(res.status, 401);
});

test("an unauthenticated admin request gets 401, not 403", async () => {
  const res = await call("/api/admin/users");
  assert.equal(res.status, 401);
  const unauthenticatedWrite = await call("/api/employees", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({}),
  });
  assert.equal(unauthenticatedWrite.status, 401);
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
  const res = await call("/api/admin/users", { headers: authHeaders() });
  assert.equal(res.status, 403);
});

test("a user token cannot create employees (403)", async () => {
  const res = await call("/api/employees", {
    method: "POST",
    headers: { "Content-Type": "application/json", ...authHeaders(true) },
    body: JSON.stringify({ name: "New Employee", email: "new@example.com" }),
  });
  assert.equal(res.status, 403);
});

test("an admin passes admin-only permission checks", async () => {
  const originalFindById = User.findById;
  const adminToken = jwt.sign(
    { sub: "64b000000000000000000004", role: "admin" },
    process.env.JWT_SECRET,
    { expiresIn: "1h" }
  );
  User.findById = () => ({ select: async () => ({ role: "admin" }) });
  const headers = {
    Cookie: `token=${adminToken}; csrfToken=${csrfToken}`,
    "x-csrf-token": csrfToken,
    "Content-Type": "application/json",
  };

  try {
    const userManagementResponse = await call("/api/admin/users/not-an-id/role", {
      method: "PATCH",
      headers,
      body: JSON.stringify({ role: "invalid" }),
    });
    const employeeResponse = await call("/api/employees", {
      method: "POST",
      headers,
      body: JSON.stringify({}),
    });
    assert.equal(userManagementResponse.status, 400);
    assert.equal(employeeResponse.status, 400);
  } finally {
    User.findById = originalFindById;
  }
});

test("register rejects a weak password and bad email (400)", async () => {
  const res = await call("/api/auth/register", json({ name: "Hari", email: "abc", password: "weak" }));
  const body = await res.json();
  assert.equal(res.status, 400);
  assert.ok(body.errors.email);
  assert.ok(body.errors.password);
});

test("register rejects passwords exceeding 72 UTF-8 bytes", async () => {
  const res = await call("/api/auth/register", json({
    name: "Hari",
    email: "byte-limit@example.com",
    password: `${"😀".repeat(40)}A1`,
  }));
  const body = await res.json();
  assert.equal(res.status, 400);
  assert.equal(body.errors.password, "Password must be 72 bytes or fewer");
});

test("register sets auth and readable CSRF cookies without returning a token", async () => {
  const originalExists = User.exists;
  const originalCreate = User.create;
  User.exists = async () => false;
  User.create = async (data) => ({
    id: "64b000000000000000000003",
    role: "user",
    name: data.name,
    email: data.email,
    toJSON() {
      return { id: this.id, role: this.role, name: this.name, email: this.email };
    },
  });

  try {
    const response = await call("/api/auth/register", json({
      name: "Register User",
      email: "register@example.com",
      password: "StrongPass123",
    }));
    assert.equal(response.status, 201);
    const body = await response.json();
    assert.deepEqual(Object.keys(body), ["user"]);

    const setCookies = response.headers.getSetCookie();
    assert.ok(setCookies.some((value) => value.startsWith("token=") && /HttpOnly/i.test(value)));
    assert.ok(setCookies.some((value) => value.startsWith("csrfToken=") && !/HttpOnly/i.test(value)));
  } finally {
    User.exists = originalExists;
    User.create = originalCreate;
  }
});

test("login rejects bad input (400)", async () => {
  const res = await call("/api/auth/login", json({ email: "nope", password: "1" }));
  assert.equal(res.status, 400);
});

test("login sets auth and CSRF cookies without returning a token; logout clears auth cookie", async () => {
  const originalFindOne = User.findOne;
  const mockUser = {
    id: "64b000000000000000000002",
    role: "user",
    email: "login@example.com",
    name: "Login User",
    password: bcrypt.hashSync("StrongPass123", 12),
  };
  User.findOne = () => ({ select: async () => mockUser });

  try {
    const loginResponse = await call("/api/auth/login", json({ email: mockUser.email, password: "StrongPass123" }));
    assert.equal(loginResponse.status, 200);
    const loginBody = await loginResponse.json();
    assert.deepEqual(Object.keys(loginBody), ["user"]);
    assert.equal("token" in loginBody, false);

    const setCookies = loginResponse.headers.getSetCookie();
    const authCookie = setCookies.find((value) => value.startsWith("token="));
    const csrfCookie = setCookies.find((value) => value.startsWith("csrfToken="));
    assert.ok(authCookie);
    assert.match(authCookie, /HttpOnly/i);
    assert.match(authCookie, /SameSite=Strict/i);
    assert.match(authCookie, /Max-Age=900/i);
    assert.ok(csrfCookie);
    const authToken = authCookie.match(/^token=([^;]+)/)[1];
    const csrfValue = csrfCookie.match(/^csrfToken=([^;]+)/)[1];

    const logoutResponse = await call("/api/auth/logout", {
      method: "POST",
      headers: {
        Cookie: `token=${authToken}; csrfToken=${csrfValue}`,
        "x-csrf-token": csrfValue,
      },
    });
    assert.equal(logoutResponse.status, 200);
    const clearedCookies = logoutResponse.headers.getSetCookie();
    assert.ok(clearedCookies.some((value) => /^token=;/.test(value) && /Expires=Thu, 01 Jan 1970/i.test(value)));
  } finally {
    User.findOne = originalFindOne;
  }
});

test("state-changing requests without x-csrf-token give 403", async () => {
  const res = await call("/api/tasks", {
    method: "POST",
    headers: { Cookie: `token=${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({}),
  });
  assert.equal(res.status, 403);
});

test("create task rejects bad data (400) when logged in", async () => {
  const res = await call("/api/tasks", json({ title: "ab", description: "short", assignedTo: "", dueDate: "tomorrow" }, true));
  const body = await res.json();
  assert.equal(res.status, 400);
  assert.ok(body.errors.title && body.errors.description && body.errors.dueDate);
});

test("task reads and mutations are scoped to the authenticated user", async () => {
  const originalFind = Task.find;
  const originalFindOneAndUpdate = Task.findOneAndUpdate;
  const originalFindOne = Task.findOne;
  const userId = "64b000000000000000000001";

  Task.find = (filter) => {
    assert.equal(filter.createdBy, userId);
    return { sort: async () => [] };
  };
  Task.findOneAndUpdate = async (filter) => {
    assert.equal(filter.createdBy, userId);
    return null;
  };
  Task.findOne = async (filter) => {
    assert.equal(filter.createdBy, userId);
    return null;
  };
  const headers = {
    Cookie: `token=${token}; csrfToken=${csrfToken}`,
    "x-csrf-token": csrfToken,
    "Content-Type": "application/json",
  };

  try {
    const listResponse = await call("/api/tasks", { headers });
    assert.equal(listResponse.status, 200);
    assert.deepEqual((await listResponse.json()).tasks, []);

    const updateResponse = await call("/api/tasks/64b000000000000000000009", {
      method: "PATCH",
      headers,
      body: JSON.stringify({ done: true }),
    });
    assert.equal(updateResponse.status, 404);

    const deleteResponse = await call("/api/tasks/64b000000000000000000009", {
      method: "DELETE",
      headers,
    });
    assert.equal(deleteResponse.status, 404);
  } finally {
    Task.find = originalFind;
    Task.findOneAndUpdate = originalFindOneAndUpdate;
    Task.findOne = originalFindOne;
  }
});

test("task image upload rejects a disallowed file type (400)", async () => {
  const form = new FormData();
  form.append("title", "Test task");
  form.append("description", "A test description long enough");
  form.append("assignedTo", "Teammate");
  form.append("priority", "Medium");
  form.append("dueDate", "2030-01-01");
  form.append("image", new Blob(["not an image"], { type: "application/x-sh" }), "bad.sh");
  const res = await call("/api/tasks", { method: "POST", headers: authHeaders(true), body: form });
  assert.equal(res.status, 400);
});

test("profile photo upload requires authentication", async () => {
  const res = await call("/api/auth/profile-photo", {
    method: "PUT",
    headers: { Cookie: `csrfToken=${csrfToken}`, "x-csrf-token": csrfToken },
    body: new FormData(),
  });
  assert.equal(res.status, 401);
});

test("profile photo upload rejects a disallowed file type (400)", async () => {
  const form = new FormData();
  form.append("image", new Blob(["not an image"], { type: "application/x-sh" }), "bad.sh");
  const res = await call("/api/auth/profile-photo", {
    method: "PUT",
    headers: authHeaders(true),
    body: form,
  });
  assert.equal(res.status, 400);
});

test("broken JSON gives 400, not a crash", async () => {
  const res = await call("/api/auth/login", { method: "POST", headers: { "Content-Type": "application/json" }, body: "{bad" });
  assert.equal(res.status, 400);
});

test("upload without a file gives 400", async () => {
  const res = await call("/api/uploads", { method: "POST", headers: authHeaders(true), body: new FormData() });
  assert.equal(res.status, 400);
});

test("upload of a disallowed file type gives 400", async () => {
  const form = new FormData();
  form.append("file", new Blob(["echo hi"], { type: "application/x-sh" }), "evil.sh");
  const res = await call("/api/uploads", { method: "POST", headers: authHeaders(true), body: form });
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
