// Tests that do NOT need a database: security, validation and error handling.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import jwt from "jsonwebtoken";
import bcrypt from "bcryptjs";
import User from "../model/User.js";
import Task from "../model/Task.js";
import Team from "../model/Team.js";
import Employee from "../model/employee.js";
import File from "../model/File.js";
import Notification from "../model/Notification.js";
import { registerSchema } from "../validators/schemas.js";

process.env.JWT_SECRET = "test_secret_test_secret_test_secret_123";
process.env.CORS_ORIGINS = "http://localhost:5173";

const { default: app } = await import("../app.js");

let server, base, token;
const originalUserFindById = User.findById;
const csrfToken = "csrf-test-token";
before(async () => {
  User.findById = (id) => ({
    select: async () => ({
      id: String(id),
      _id: String(id),
      role: String(id) === "64b000000000000000000004" ? "admin" : "user",
      isActive: true,
      email: String(id) === "64b000000000000000000001" ? "arun@example.com" : "admin@example.com",
    }),
  });
  await new Promise((r) => (server = app.listen(0, r)));
  base = `http://localhost:${server.address().port}`;
  token = jwt.sign({ sub: "64b000000000000000000001", role: "user" }, process.env.JWT_SECRET, { expiresIn: "1h" });
});
after(async () => {
  User.findById = originalUserFindById;
  await new Promise((resolve) => server.close(resolve));
});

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

test("disabled accounts are rejected and stale admin claims do not grant admin access", async () => {
  const originalFindById = User.findById;
  const disabledToken = jwt.sign(
    { sub: "64b000000000000000000001", role: "user" },
    process.env.JWT_SECRET,
    { expiresIn: "1h" }
  );
  const staleAdminToken = jwt.sign(
    { sub: "64b000000000000000000004", role: "admin" },
    process.env.JWT_SECRET,
    { expiresIn: "1h" }
  );

  try {
    User.findById = (id) => ({
      select: async () => ({
        id: String(id),
        role: String(id) === "64b000000000000000000004" ? "user" : "user",
        isActive: String(id) !== "64b000000000000000000001",
      }),
    });
    const disabledResponse = await call("/api/tasks", { headers: { Cookie: `token=${disabledToken}` } });
    assert.equal(disabledResponse.status, 401);
    const demotedResponse = await call("/api/admin/users", { headers: { Cookie: `token=${staleAdminToken}` } });
    assert.equal(demotedResponse.status, 403);
  } finally {
    User.findById = originalFindById;
  }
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

test("admin can create an employee linked to an existing account", async () => {
  const originalFindOne = Employee.findOne;
  const originalCreate = Employee.create;
  const adminToken = jwt.sign(
    { sub: "64b000000000000000000004", role: "admin" },
    process.env.JWT_SECRET,
    { expiresIn: "1h" }
  );
  let created;
  Employee.findOne = async () => null;
  Employee.create = async (data) => {
    created = data;
    return { id: "64b000000000000000000012", ...data };
  };

  try {
    const response = await call("/api/employees", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: `token=${adminToken}; csrfToken=${csrfToken}`,
        "x-csrf-token": csrfToken,
      },
      body: JSON.stringify({
        name: "Arun",
        email: "arun@example.com",
        department: "Engineering",
        designation: "Developer",
        userId: "64b000000000000000000001",
      }),
    });
    assert.equal(response.status, 201);
    assert.equal(String(created.userId), "64b000000000000000000001");
    assert.equal(created.designation, "Developer");
    const body = await response.json();
    assert.equal(body.employee.name, "Arun");
    assert.equal("password" in body.employee, false);
  } finally {
    Employee.findOne = originalFindOne;
    Employee.create = originalCreate;
  }
});

test("employee sees assigned tasks and can update only task status", async () => {
  const originalTeamDistinct = Team.distinct;
  const originalEmployeeFindOne = Employee.findOne;
  const originalTaskFind = Task.find;
  const originalTaskFindOne = Task.findOne;
  const originalTaskFindOneAndUpdate = Task.findOneAndUpdate;
  const teamId = "64b000000000000000000008";
  const employeeId = "64b000000000000000000013";
  const taskId = "64b000000000000000000014";
  let savedUpdate;
  const employee = { _id: employeeId, name: "Arun", department: "Engineering", designation: "Developer" };
  const task = {
    id: taskId,
    _id: taskId,
    title: "Prepare report",
    description: "Prepare the monthly status report.",
    assignedTo: employeeId,
    createdBy: "64b000000000000000000004",
    teamId,
    priority: "Medium",
    dueDate: "2026-12-10",
    status: "Pending",
  };
  Team.distinct = async () => [teamId];
  Employee.findOne = () => ({ select: async () => ({ _id: employeeId }) });
  Task.find = (filter) => ({
    populate() { return this; },
    sort: async () => {
      assert.deepEqual(filter.$or, [{ createdBy: "64b000000000000000000001" }, { assignedTo: employeeId }]);
      return [{ ...task, assignedTo: employee }];
    },
  });
  Task.findOne = async (filter) => {
    assert.deepEqual(filter.teamId, { $in: [teamId] });
    return task;
  };
  Task.findOneAndUpdate = async (_filter, updates) => {
    savedUpdate = updates;
    return {
      ...task,
      ...updates,
      populate: async function () { this.assignedTo = employee; },
    };
  };
  const headers = {
    Cookie: `token=${token}; csrfToken=${csrfToken}`,
    "x-csrf-token": csrfToken,
    "Content-Type": "application/json",
  };

  try {
    const listResponse = await call("/api/tasks?scope=mine", { headers });
    assert.equal(listResponse.status, 200);
    assert.equal((await listResponse.json()).tasks[0].assignedTo.name, "Arun");

    const updateResponse = await call(`/api/tasks/${taskId}`, {
      method: "PATCH",
      headers,
      body: JSON.stringify({ status: "In Progress" }),
    });
    assert.equal(updateResponse.status, 200);
    assert.deepEqual(savedUpdate, { status: "In Progress" });

    const forbiddenUpdate = await call(`/api/tasks/${taskId}`, {
      method: "PATCH",
      headers,
      body: JSON.stringify({ title: "Changed by assignee" }),
    });
    assert.equal(forbiddenUpdate.status, 403);
  } finally {
    Team.distinct = originalTeamDistinct;
    Employee.findOne = originalEmployeeFindOne;
    Task.find = originalTaskFind;
    Task.findOne = originalTaskFindOne;
    Task.findOneAndUpdate = originalTaskFindOneAndUpdate;
  }
});

test("task creation stores employee and team references", async () => {
  const originalTeamFindOneAndUpdate = Team.findOneAndUpdate;
  const originalTeamUpdateOne = Team.updateOne;
  const originalEmployeeFindOne = Employee.findOne;
  const originalTaskCreate = Task.create;
  const teamId = "64b000000000000000000008";
  const employeeId = "64b000000000000000000013";
  const taskId = "64b000000000000000000014";
  const employee = {
    _id: employeeId,
    userId: "64b000000000000000000001",
    name: "Arun",
    department: "Engineering",
    designation: "Developer",
  };
  let created;
  let membershipUpdate;
  Team.findOneAndUpdate = async () => ({ _id: teamId });
  Team.updateOne = async (...args) => { membershipUpdate = args; };
  Employee.findOne = async () => employee;
  Task.create = async (data) => {
    created = data;
    return {
      ...data,
      id: taskId,
      populate: async function () { this.assignedTo = employee; },
      toJSON() {
        return {
          id: this.id,
          title: this.title,
          assignedTo: this.assignedTo,
          teamId: this.teamId,
          createdBy: this.createdBy,
          status: this.status,
        };
      },
    };
  };

  try {
    const response = await call("/api/tasks", json({
      title: "Prepare report",
      description: "Prepare the monthly status report.",
      assignedTo: employeeId,
      priority: "High",
      dueDate: "2026-12-10",
    }, true));
    assert.equal(response.status, 201);
    assert.equal(String(created.assignedTo), employeeId);
    assert.equal(String(created.teamId), teamId);
    assert.equal(String(created.createdBy), "64b000000000000000000001");
    assert.equal(created.status, "Pending");
    assert.deepEqual(membershipUpdate[1], { $addToSet: { members: employee.userId } });
    assert.equal((await response.json()).task.assignedTo.name, "Arun");
  } finally {
    Team.findOneAndUpdate = originalTeamFindOneAndUpdate;
    Team.updateOne = originalTeamUpdateOne;
    Employee.findOne = originalEmployeeFindOne;
    Task.create = originalTaskCreate;
  }
});

test("notification reads and updates are scoped to the current user", async () => {
  const originalEmployeeFindOne = Employee.findOne;
  const originalNotificationFind = Notification.find;
  const originalNotificationUpdate = Notification.findOneAndUpdate;
  const userId = "64b000000000000000000001";
  let updateFilter;
  Employee.findOne = () => ({ select: async () => null });
  Notification.find = (filter) => ({
    sort() { return this; },
    limit: async () => {
      assert.deepEqual(filter, { userId });
      return [{ id: "64b000000000000000000015", message: "Assigned a task", readAt: null }];
    },
  });
  Notification.findOneAndUpdate = async (filter) => {
    updateFilter = filter;
    return null;
  };
  const headers = {
    Cookie: `token=${token}; csrfToken=${csrfToken}`,
    "x-csrf-token": csrfToken,
    "Content-Type": "application/json",
  };

  try {
    const listResponse = await call("/api/notifications", { headers });
    assert.equal(listResponse.status, 200);
    assert.equal((await listResponse.json()).notifications[0].message, "Assigned a task");
    const readResponse = await call("/api/notifications/64b000000000000000000015/read", {
      method: "PATCH",
      headers,
      body: JSON.stringify({}),
    });
    assert.equal(readResponse.status, 404);
    assert.deepEqual(updateFilter, { _id: "64b000000000000000000015", userId });
  } finally {
    Employee.findOne = originalEmployeeFindOne;
    Notification.find = originalNotificationFind;
    Notification.findOneAndUpdate = originalNotificationUpdate;
  }
});

test("task and file JSON do not expose stored Cloudinary URLs", () => {
  const task = new Task({
    title: "Secure image",
    description: "A private task image.",
    assignedTo: "64b000000000000000000013",
    teamId: "64b000000000000000000008",
    dueDate: "2030-01-01",
    createdBy: "64b000000000000000000001",
    imageUrl: "https://res.cloudinary.com/example/image/upload/task.png",
  }).toJSON();
  const file = new File({
    originalName: "report.pdf",
    filename: "pulsework/report",
    mimetype: "application/pdf",
    size: 12,
    url: "https://res.cloudinary.com/example/raw/upload/report.pdf",
    uploadedBy: "64b000000000000000000001",
  }).toJSON();
  assert.equal(task.imageUrl, `/tasks/${task.id}/image`);
  assert.equal(file.url, undefined);
  assert.equal(file.filename, undefined);
});

test("employee deletion preserves assigned-task history by deactivating the employee", async () => {
  const originalFindById = Employee.findById;
  const originalTaskFindOne = Task.collection.findOne;
  const adminToken = jwt.sign(
    { sub: "64b000000000000000000004", role: "admin" },
    process.env.JWT_SECRET,
    { expiresIn: "1h" }
  );
  const employee = {
    _id: "64b000000000000000000013",
    name: "Arun",
    status: "active",
    save: async function () {},
  };
  Employee.findById = async () => employee;
  Task.collection.findOne = async (filter) => {
    assert.deepEqual(filter, { $or: [{ assignedTo: employee._id }, { assignedTo: employee.name }] });
    return true;
  };

  try {
    const response = await call(`/api/employees/${employee._id}`, {
      method: "DELETE",
      headers: {
        Cookie: `token=${adminToken}; csrfToken=${csrfToken}`,
        "x-csrf-token": csrfToken,
      },
    });
    assert.equal(response.status, 200);
    assert.equal(employee.status, "inactive");
    assert.match((await response.json()).message, /deactivated instead/);
  } finally {
    Employee.findById = originalFindById;
    Task.collection.findOne = originalTaskFindOne;
  }
});

test("file deletion does not find another user's file", async () => {
  const originalFileFindOne = File.findOne;
  File.findOne = async (filter) => {
    assert.deepEqual(filter, {
      _id: "64b000000000000000000016",
      uploadedBy: "64b000000000000000000001",
    });
    return null;
  };
  try {
    const response = await call("/api/uploads/64b000000000000000000016", {
      method: "DELETE",
      headers: authHeaders(true),
    });
    assert.equal(response.status, 404);
  } finally {
    File.findOne = originalFileFindOne;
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

test("CSRF accepts the configured frontend loopback alias", async () => {
  const res = await call("/api/tasks", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Cookie: `token=${token}; csrfToken=${csrfToken}`,
      "x-csrf-token": csrfToken,
      Origin: "http://127.0.0.1:5173",
    },
    body: JSON.stringify({}),
  });
  assert.equal(res.status, 400);
});

test("AI description requires authentication and CSRF protection", async () => {
  const unauthenticated = await call("/api/ai/task-description", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ title: "Prepare project outline" }),
  });
  assert.equal(unauthenticated.status, 401);

  const missingCsrf = await call("/api/ai/task-description", {
    method: "POST",
    headers: { "Content-Type": "application/json", Cookie: `token=${token}` },
    body: JSON.stringify({ title: "Prepare project outline" }),
  });
  assert.equal(missingCsrf.status, 403);
});

test("AI description returns a clear response when Gemini is not configured", async () => {
  const originalApiKey = process.env.GEMINI_API_KEY;
  delete process.env.GEMINI_API_KEY;
  try {
    const res = await call("/api/ai/task-description", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: `token=${token}; csrfToken=${csrfToken}`,
        "x-csrf-token": csrfToken,
      },
      body: JSON.stringify({ title: "Prepare project outline" }),
    });
    assert.equal(res.status, 503);
    assert.deepEqual(await res.json(), { message: "AI descriptions are not configured" });
  } finally {
    if (originalApiKey === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = originalApiKey;
  }
});

test("AI description calls Gemini with the server key and returns generated text", async () => {
  const originalApiKey = process.env.GEMINI_API_KEY;
  const originalFetch = globalThis.fetch;
  process.env.GEMINI_API_KEY = "test-gemini-api-key";
  let upstreamRequest;
  globalThis.fetch = async (input, options) => {
    if (String(input).startsWith("https://generativelanguage.googleapis.com/")) {
      upstreamRequest = { url: String(input), options };
      return new Response(JSON.stringify({
        candidates: [{ content: { parts: [{ text: "Break the project outline into clear, actionable sections." }] } }],
      }), { status: 200, headers: { "Content-Type": "application/json" } });
    }
    return originalFetch(input, options);
  };

  try {
    const res = await call("/api/ai/task-description", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: `token=${token}; csrfToken=${csrfToken}`,
        "x-csrf-token": csrfToken,
      },
      body: JSON.stringify({ title: "Prepare project outline", context: "Include milestones" }),
    });
    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), {
      description: "Break the project outline into clear, actionable sections.",
    });
    assert.ok(upstreamRequest);
    assert.equal(new URL(upstreamRequest.url).search, "");
    assert.equal(new Headers(upstreamRequest.options.headers).get("x-goog-api-key"), "test-gemini-api-key");
  } finally {
    globalThis.fetch = originalFetch;
    if (originalApiKey === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = originalApiKey;
  }
});

test("AI project planning returns validated drafts without saving tasks", async () => {
  const originalApiKey = process.env.GEMINI_API_KEY;
  const originalFetch = globalThis.fetch;
  process.env.GEMINI_API_KEY = "test-gemini-api-key";
  let upstreamRequest;
  const suggestedPlan = {
    projectTitle: "Launch",
    tasks: [{
      title: "Plan milestones",
      description: "Define project milestones and delivery checkpoints.",
      priority: "High",
      dueDate: "2030-01-10",
      subtasks: ["List major milestones"],
    }],
  };
  globalThis.fetch = async (input, options) => {
    if (String(input).startsWith("https://generativelanguage.googleapis.com/")) {
      upstreamRequest = { options };
      return new Response(JSON.stringify({
        candidates: [{ content: { parts: [{ text: JSON.stringify(suggestedPlan) }] } }],
      }), { status: 200, headers: { "Content-Type": "application/json" } });
    }
    return originalFetch(input, options);
  };

  try {
    const res = await call("/api/ai/project-plan", json({
      title: "Launch",
      description: "Launch the new project and prepare a delivery plan.",
    }, true));
    assert.equal(res.status, 200);
    assert.deepEqual((await res.json()).plan, suggestedPlan);
    assert.equal(JSON.parse(upstreamRequest.options.body).generationConfig.responseMimeType, "application/json");
    assert.equal(new Headers(upstreamRequest.options.headers).get("x-goog-api-key"), "test-gemini-api-key");
  } finally {
    globalThis.fetch = originalFetch;
    if (originalApiKey === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = originalApiKey;
  }
});

test("AI project planning rejects malformed generated JSON", async () => {
  const originalApiKey = process.env.GEMINI_API_KEY;
  const originalFetch = globalThis.fetch;
  process.env.GEMINI_API_KEY = "test-gemini-api-key";
  globalThis.fetch = async (input, options) => {
    if (String(input).startsWith("https://generativelanguage.googleapis.com/")) {
      return new Response(JSON.stringify({
        candidates: [{ content: { parts: [{ text: "{\"tasks\":[]}" }] } }],
      }), { status: 200, headers: { "Content-Type": "application/json" } });
    }
    return originalFetch(input, options);
  };

  try {
    const res = await call("/api/ai/project-plan", json({
      title: "Launch",
      description: "Launch the new project and prepare a delivery plan.",
    }, true));
    assert.equal(res.status, 502);
    assert.match((await res.json()).message, /required format/);
  } finally {
    globalThis.fetch = originalFetch;
    if (originalApiKey === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = originalApiKey;
  }
});

test("create task rejects bad data (400) when logged in", async () => {
  const res = await call("/api/tasks", json({ title: "ab", description: "short", assignedTo: "", dueDate: "tomorrow" }, true));
  const body = await res.json();
  assert.equal(res.status, 400);
  assert.ok(body.errors.title && body.errors.description && body.errors.dueDate);
});

test("task reads and mutations are scoped to the authenticated user", async () => {
  const originalFind = Task.find;
  const originalFindOne = Task.findOne;
  const originalTeamDistinct = Team.distinct;
  const originalEmployeeFindOne = Employee.findOne;
  const userId = "64b000000000000000000001";

  Team.distinct = async () => ["64b000000000000000000008"];
  Employee.findOne = () => ({ select: async () => null });
  Task.find = (filter) => {
    assert.deepEqual(filter.teamId, { $in: ["64b000000000000000000008"] });
    assert.deepEqual(filter.$or, [{ createdBy: userId }]);
    return {
      populate() { return this; },
      sort: async () => [],
    };
  };
  Task.findOne = async (filter) => {
    assert.deepEqual(filter.teamId, { $in: ["64b000000000000000000008"] });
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

    const inaccessibleTaskResponse = await call("/api/tasks/64b000000000000000000009", { headers });
    assert.equal(inaccessibleTaskResponse.status, 404);
  } finally {
    Task.find = originalFind;
    Task.findOne = originalFindOne;
    Team.distinct = originalTeamDistinct;
    Employee.findOne = originalEmployeeFindOne;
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

test("upload rejects a file whose content does not match its claimed MIME type", async () => {
  const form = new FormData();
  form.append("file", new Blob(["not a PNG"], { type: "image/png" }), "fake.png");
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
