// Tests that do NOT need a database: security, validation and error handling.
import { createServer } from "node:http";
import { expect, test, beforeAll as before, afterAll as after } from "@jest/globals";
import { closeLogger } from "../config/logger.js";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import jwt from "jsonwebtoken";
import bcrypt from "bcryptjs";
import User from "../model/User.js";
import Task from "../model/Task.js";
import Team from "../model/Team.js";
import Employee from "../model/employee.js";
import File from "../model/File.js";
import Comment from "../model/Comment.js";
import Notification from "../model/Notification.js";
import ActivityLog from "../model/ActivityLog.js";
import cloudinary from "../config/cloudinaryConfig.js";
import RevokedToken from "../model/RevokedToken.js";
import RefreshToken from "../model/RefreshToken.js";
import OneTimeAuthToken from "../model/OneTimeAuthToken.js";
import AIDailyUsage from "../model/AIDailyUsage.js";
import AIUsageLog from "../model/AIUsageLog.js";
import TeamInvitation from "../model/TeamInvitation.js";
import { registerSchema } from "../validators/schemas.js";
import { hashAccessToken } from "../services/tokenRevocation.js";
import { rotateRefreshToken } from "../services/refreshTokens.js";
import { JWT_AUDIENCE, JWT_ISSUER } from "../config/jwtConfig.js";

process.env.JWT_SECRET = "test_secret_test_secret_test_secret_123";
process.env.CORS_ORIGINS = "http://localhost:5173";
delete process.env.MONGO_URI;
delete process.env.MONGODB_USERNAME;
delete process.env.MONGODB_PASSWORD;
const signTestToken = (payload, options = {}) => jwt.sign(payload, process.env.JWT_SECRET, {
  issuer: JWT_ISSUER,
  audience: JWT_AUDIENCE,
  ...options,
});

const { default: app } = await import("../app.js");

function resolvedQuery(value) {
  return {
    select() { return this; },
    session() { return this; },
    then(resolve, reject) { return Promise.resolve(value).then(resolve, reject); },
  };
}

let server, base, token;
const originalUserFindById = User.findById;
const originalRevokedTokenExists = RevokedToken.exists;
const originalRevokedTokenUpdateOne = RevokedToken.updateOne;
const originalStartSession = mongoose.startSession;
const originalActivityLogCreate = ActivityLog.create;
const originalNotificationUpdateOne = Notification.updateOne;
const originalDailyUsageFindOneAndUpdate = AIDailyUsage.findOneAndUpdate;
const originalDailyUsageUpdateOne = AIDailyUsage.updateOne;
const originalAIUsageLogCreate = AIUsageLog.create;
before(async () => {
  const session = {
    withTransaction: async (callback) => callback(session),
    endSession: async () => {},
  };
  mongoose.startSession = async () => session;
  ActivityLog.create = async (documents) => documents;
  Notification.updateOne = async () => ({ acknowledged: true });
  let aiUsageCount = 0;
  AIDailyUsage.findOneAndUpdate = async () => ({ _id: "ai-daily", count: ++aiUsageCount });
  AIDailyUsage.updateOne = async () => ({ acknowledged: true });
  AIUsageLog.create = async () => ({});
  RevokedToken.exists = async () => null;
  RevokedToken.updateOne = async () => ({ acknowledged: true });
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
  token = signTestToken({ sub: "64b000000000000000000001", role: "user" }, { expiresIn: "1h" });
});
after(async () => {
  mongoose.startSession = originalStartSession;
  ActivityLog.create = originalActivityLogCreate;
  Notification.updateOne = originalNotificationUpdateOne;
  AIDailyUsage.findOneAndUpdate = originalDailyUsageFindOneAndUpdate;
  AIDailyUsage.updateOne = originalDailyUsageUpdateOne;
  AIUsageLog.create = originalAIUsageLogCreate;
  User.findById = originalUserFindById;
  RevokedToken.exists = originalRevokedTokenExists;
  RevokedToken.updateOne = originalRevokedTokenUpdateOne;
  await new Promise((resolve) => server.close(resolve));
  await closeLogger();
});

const call = (path, opts = {}) => fetch(base + path, opts);
const json = (body, auth = false) => ({
  method: "POST",
  headers: {
    "Content-Type": "application/json",
    ...(auth && { Authorization: `Bearer ${token}` }),
  },
  body: JSON.stringify(body),
});
const authHeaders = () => ({ Authorization: `Bearer ${token}` });

test("health check works", async () => {
  const rootHealth = await call("/health");
  assert.equal(rootHealth.status, 200);
  assert.equal((await rootHealth.json()).status, "ok");

  const res = await call("/api/health");
  assert.equal(res.status, 200);
  assert.equal((await res.json()).status, "ok");
});

test("liveness and readiness health endpoints expose no dependency details", async () => {
  const live = await call("/api/health/live");
  assert.equal(live.status, 200);
  expect(await live.json()).toEqual({ status: "live" });

  const ready = await call("/api/health/ready");
  assert.equal(ready.status, 503);
  const result = await ready.json();
  assert.equal(result.status, "not_ready");
  assert.equal(Object.hasOwn(result, "dependencies"), false);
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

test("requests without a bearer token give 401; cookie tokens are not accepted", async () => {
  const res = await call("/api/tasks");
  assert.equal(res.status, 401);
  const cookieOnly = await call("/api/admin/users", { headers: { Cookie: `token=${token}` } });
  assert.equal(cookieOnly.status, 401);
  const bearerOnly = await call("/api/admin/users", { headers: { Authorization: `Bearer ${token}` } });
  assert.equal(bearerOnly.status, 403);
});

test("an expired token gives 401", async () => {
  const expiredToken = signTestToken({ sub: "64b000000000000000000001", role: "user" }, { expiresIn: -1 });
  const res = await call("/api/tasks", { headers: { Authorization: `Bearer ${expiredToken}` } });
  assert.equal(res.status, 401);
});

test("tokens must have the expected issuer and audience", async () => {
  const claims = { sub: "64b000000000000000000001", role: "user" };
  const invalidTokens = [
    jwt.sign(claims, process.env.JWT_SECRET, { expiresIn: "1h" }),
    signTestToken(claims, { issuer: "another-api", expiresIn: "1h" }),
    signTestToken(claims, { audience: "another-client", expiresIn: "1h" }),
  ];

  for (const invalidToken of invalidTokens) {
    const response = await call("/api/tasks", {
      headers: { Authorization: `Bearer ${invalidToken}` },
    });
    assert.equal(response.status, 401);
  }
});

test("malformed and non-expiring tokens give 401", async () => {
  const malformedResponse = await call("/api/tasks", {
    headers: { Authorization: "Bearer not-a-jwt" },
  });
  const noExpiryToken = signTestToken({ sub: "64b000000000000000000001", role: "user" });
  const noExpiryResponse = await call("/api/tasks", {
    headers: { Authorization: `Bearer ${noExpiryToken}` },
  });
  assert.equal(malformedResponse.status, 401);
  assert.equal(noExpiryResponse.status, 401);
});

test("a token signed with a different algorithm gives 401", async () => {
  const differentAlgorithmToken = signTestToken(
    { sub: "64b000000000000000000001", role: "user" },
    { algorithm: "HS384", expiresIn: "1h" }
  );
  const res = await call("/api/tasks", { headers: { Authorization: `Bearer ${differentAlgorithmToken}` } });
  assert.equal(res.status, 401);
});

test("a token signed with none gives 401", async () => {
  const noneToken = jwt.sign({ sub: "64b000000000000000000001", role: "user" }, null, { algorithm: "none", expiresIn: "1h" });
  const res = await call("/api/tasks", { headers: { Authorization: `Bearer ${noneToken}` } });
  assert.equal(res.status, 401);
});

test("a token without a valid role or subject is rejected (401)", async () => {
  const rolelessToken = signTestToken({ id: "64b000000000000000000001" }, { expiresIn: "1h" });
  const res = await call("/api/tasks", { headers: { Authorization: `Bearer ${rolelessToken}` } });
  assert.equal(res.status, 401);
});

test("a token with an unknown role gets 401", async () => {
  const unknownRoleToken = signTestToken(
    { sub: "64b000000000000000000001", role: "owner" },
    { expiresIn: "1h" }
  );
  const res = await call("/api/admin/users", { headers: { Authorization: `Bearer ${unknownRoleToken}` } });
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
  const disabledToken = signTestToken(
    { sub: "64b000000000000000000001", role: "user" },
    { expiresIn: "1h" }
  );
  const staleAdminToken = signTestToken(
    { sub: "64b000000000000000000004", role: "admin" },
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
    const disabledResponse = await call("/api/tasks", { headers: { Authorization: `Bearer ${disabledToken}` } });
    assert.equal(disabledResponse.status, 401);
    const demotedResponse = await call("/api/admin/users", { headers: { Authorization: `Bearer ${staleAdminToken}` } });
    assert.equal(demotedResponse.status, 403);
  } finally {
    User.findById = originalFindById;
  }
});

test("public registration cannot assign the admin role", () => {
  const input = {
    name: "Regular User",
    email: "regular@example.com",
    password: "StrongPass123!",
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
  const adminToken = signTestToken(
    { sub: "64b000000000000000000004", role: "admin" },
    { expiresIn: "1h" }
  );
  User.findById = () => ({ select: async () => ({ role: "admin" }) });
  const headers = {
    Authorization: `Bearer ${adminToken}`,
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
  const adminToken = signTestToken(
    { sub: "64b000000000000000000004", role: "admin" },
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
        Authorization: `Bearer ${adminToken}`,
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
  const originalTaskCountDocuments = Task.countDocuments;
  const originalTaskFindOne = Task.findOne;
  const originalTaskFindOneAndUpdate = Task.findOneAndUpdate;
  const originalTeamFindById = Team.findById;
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
  Team.findById = () => resolvedQuery({
    _id: teamId,
    createdBy: "64b000000000000000000004",
    members: ["64b000000000000000000001"],
    memberRoles: [{ userId: "64b000000000000000000004", role: "owner" }],
  });
  Employee.findOne = () => ({ select: async () => ({ _id: employeeId }) });
  Task.find = (filter) => ({
    populate() { return this; },
    sort(sort) {
      assert.deepEqual(filter.$or, [{ createdBy: "64b000000000000000000001" }, { assignedTo: employeeId }]);
      assert.equal(sort.dueDate, 1);
      return this;
    },
    skip(offset) { assert.equal(offset, 0); return this; },
    limit(size) { return Promise.resolve(size === 10 ? [{ ...task, assignedTo: employee }] : []); },
  });
  Task.countDocuments = async (filter) => {
    assert.deepEqual(filter.status, { $in: ["Pending"] });
    assert.equal(filter.priority, "Medium");
    assert.equal(filter.$and[0].$or[0].title.$regex, "report\\.\\*");
    return 1;
  };
  Task.findOne = (filter) => {
    assert.deepEqual(filter.teamId, { $in: [teamId] });
    return resolvedQuery(task);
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
    Authorization: `Bearer ${token}`,
    "Content-Type": "application/json",
  };

  try {
    const listResponse = await call(
      "/api/tasks?scope=mine&limit=10&sortBy=dueDate&sortOrder=asc&status=Pending&priority=Medium&search=report.*",
      { headers }
    );
    assert.equal(listResponse.status, 200);
    const taskList = await listResponse.json();
    assert.equal(taskList.tasks[0].assignedTo.name, "Arun");
    expect(taskList.pagination).toEqual({ page: 1, limit: 10, total: 1, totalPages: 1 });

    const updateResponse = await call(`/api/tasks/${taskId}`, {
      method: "PATCH",
      headers,
      body: JSON.stringify({ status: "In Progress" }),
    });
    assert.equal(updateResponse.status, 200);
    assert.equal(savedUpdate.$set.status, "In Progress");
    assert.ok(savedUpdate.$set.startedAt instanceof Date);

    const forbiddenUpdate = await call(`/api/tasks/${taskId}`, {
      method: "PATCH",
      headers,
      body: JSON.stringify({ title: "Changed by assignee" }),
    });
    assert.equal(forbiddenUpdate.status, 403);
  } finally {
    Team.distinct = originalTeamDistinct;
    Team.findById = originalTeamFindById;
    Employee.findOne = originalEmployeeFindOne;
    Task.find = originalTaskFind;
    Task.countDocuments = originalTaskCountDocuments;
    Task.findOne = originalTaskFindOne;
    Task.findOneAndUpdate = originalTaskFindOneAndUpdate;
  }
});

test("task list rejects limits over 100", async () => {
  const response = await call("/api/tasks?limit=101", { headers: authHeaders() });
  assert.equal(response.status, 400);
});

test("task list preserves the invalid-scope response", async () => {
  const response = await call("/api/tasks?scope=invalid", { headers: authHeaders() });
  assert.equal(response.status, 400);
  expect(await response.json()).toEqual({ message: "Choose a valid task scope" });
});

test("non-admin users cannot assign an employee when creating a task", async () => {
  const originalTeamFind = Team.find;
  const originalTeamFindOne = Team.findOne;
  Team.find = () => ({ select: async () => [{ _id: "64b000000000000000000008" }] });
  Team.findOne = () => resolvedQuery({
    _id: "64b000000000000000000008",
    createdBy: "64b000000000000000000004",
    members: ["64b000000000000000000001"],
    memberRoles: [{ userId: "64b000000000000000000004", role: "owner" }],
  });
  try {
    const response = await call("/api/tasks", json({
      title: "Prepare report",
      description: "Prepare the monthly status report.",
      assignedTo: "64b000000000000000000013",
      priority: "High",
      dueDate: "2026-12-10",
    }, true));
    assert.equal(response.status, 403);
    assert.match((await response.json()).message, /team owners and managers/);
  } finally {
    Team.find = originalTeamFind;
    Team.findOne = originalTeamFindOne;
  }
});

test("regular users can create tasks without assigning an employee", async () => {
  const originalTeamFind = Team.find;
  const originalTeamFindOne = Team.findOne;
  const originalTaskCreate = Task.create;
  let created;
  Team.find = () => ({ select: async () => [{ _id: "64b000000000000000000008" }] });
  Team.findOne = () => resolvedQuery({
    _id: "64b000000000000000000008",
    createdBy: "64b000000000000000000004",
    members: ["64b000000000000000000001"],
    memberRoles: [{ userId: "64b000000000000000000004", role: "owner" }],
  });
  Task.create = async (input) => {
    const data = Array.isArray(input) ? input[0] : input;
    created = data;
    const record = {
      ...data,
      id: "64b000000000000000000014",
      _id: "64b000000000000000000014",
      populate: async function () {},
      toJSON() {
        return { id: this.id, title: this.title, assignedTo: this.assignedTo };
      },
    };
    return Array.isArray(input) ? [record] : record;
  };

  try {
    const response = await call("/api/tasks", json({
      title: "Prepare report",
      description: "Prepare the monthly status report.",
      priority: "High",
      dueDate: "2026-12-10",
    }, true));

    assert.equal(response.status, 201);
    assert.equal(created.assignedTo, null);
    assert.equal((await response.json()).task.assignedTo, null);
  } finally {
    Team.find = originalTeamFind;
    Team.findOne = originalTeamFindOne;
    Task.create = originalTaskCreate;
  }
});

test("non-admin task creators cannot assign or reassign employees", async () => {
  const originalTeamDistinct = Team.distinct;
  const originalEmployeeFindOne = Employee.findOne;
  const originalTaskFindOne = Task.findOne;
  const originalTaskFindOneAndUpdate = Task.findOneAndUpdate;
  const originalTeamFindById = Team.findById;
  const userId = "64b000000000000000000001";
  const taskId = "64b000000000000000000014";
  let updateCalled = false;
  Team.distinct = async () => ["64b000000000000000000008"];
  Employee.findOne = () => ({ select: async () => null });
  const task = {
    _id: taskId,
    createdBy: userId,
    assignedTo: null,
    teamId: "64b000000000000000000008",
  };
  Team.findById = () => resolvedQuery({
    _id: "64b000000000000000000008",
    createdBy: "64b000000000000000000004",
    members: [userId],
    memberRoles: [{ userId, role: "member" }],
  });
  Task.findOne = () => resolvedQuery(task);
  Task.findOneAndUpdate = async () => {
    updateCalled = true;
    throw new Error("Task assignment update should have been rejected");
  };

  try {
    const response = await call(`/api/tasks/${taskId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json", ...authHeaders() },
      body: JSON.stringify({ assignedTo: "64b000000000000000000013" }),
    });

    assert.equal(response.status, 403);
    assert.equal(updateCalled, false);
  } finally {
    Team.distinct = originalTeamDistinct;
    Team.findById = originalTeamFindById;
    Employee.findOne = originalEmployeeFindOne;
    Task.findOne = originalTaskFindOne;
    Task.findOneAndUpdate = originalTaskFindOneAndUpdate;
  }
});

test("admin task creation stores employee and team references", async () => {
  const originalTeamFind = Team.find;
  const originalTeamFindOne = Team.findOne;
  const originalEmployeeFindOne = Employee.findOne;
  const originalUserFindById = User.findById;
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
  const adminToken = signTestToken(
    { sub: "64b000000000000000000004", role: "admin" },
    { expiresIn: "1h" }
  );
  let created;
  Team.find = () => ({ select: async () => [{ _id: teamId }] });
  Team.findOne = () => resolvedQuery({
    _id: teamId,
    createdBy: "64b000000000000000000004",
    members: ["64b000000000000000000001"],
    memberRoles: [{ userId: "64b000000000000000000004", role: "owner" }],
    timeZone: "Asia/Kolkata",
  });
  Employee.findOne = () => resolvedQuery(employee);
  User.findById = (id) => resolvedQuery(String(id) === "64b000000000000000000004"
    ? { _id: id, role: "admin", isActive: true }
    : { _id: employee.userId, isActive: true });
  Task.create = async (input) => {
    const data = Array.isArray(input) ? input[0] : input;
    created = data;
    const record = {
      ...data,
      _id: taskId,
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
    return Array.isArray(input) ? [record] : record;
  };

  try {
    const response = await call("/api/tasks", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${adminToken}`,
      },
      body: JSON.stringify({
        title: "Prepare report",
        description: "Prepare the monthly status report.",
        assignedTo: employeeId,
        priority: "High",
        dueDate: "2026-12-10",
      }),
    });
    assert.equal(response.status, 201);
    assert.equal(String(created.assignedTo), employeeId);
    assert.equal(String(created.teamId), teamId);
    assert.equal(String(created.createdBy), "64b000000000000000000004");
    assert.equal(created.status, "Pending");
    assert.equal((await response.json()).task.assignedTo.name, "Arun");
  } finally {
    Team.find = originalTeamFind;
    Team.findOne = originalTeamFindOne;
    Employee.findOne = originalEmployeeFindOne;
    User.findById = originalUserFindById;
    Task.create = originalTaskCreate;
  }
});

test("notification reads and updates are scoped to the current user", async () => {
  const originalEmployeeFindOne = Employee.findOne;
  const originalNotificationFind = Notification.find;
  const originalNotificationUpdate = Notification.findOneAndUpdate;
  const originalNotificationUpdateOne = Notification.updateOne;
  const userId = "64b000000000000000000001";
  let updateFilter;
  let employeeLookups = 0;
  let notificationWrites = 0;
  Employee.findOne = () => {
    employeeLookups += 1;
    return { select: async () => null };
  };
  Notification.updateOne = async () => {
    notificationWrites += 1;
    return { acknowledged: true };
  };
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
    Authorization: `Bearer ${token}`,
    "Content-Type": "application/json",
  };

  try {
    const listResponse = await call("/api/notifications", { headers });
    assert.equal(listResponse.status, 200);
    assert.equal((await listResponse.json()).notifications[0].message, "Assigned a task");
    assert.equal(employeeLookups, 0, "notification reads must not query or create deadline notifications");
    assert.equal(notificationWrites, 0, "GET /api/notifications must not write notifications");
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
    Notification.updateOne = originalNotificationUpdateOne;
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
  const adminToken = signTestToken(
    { sub: "64b000000000000000000004", role: "admin" },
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
      headers: { Authorization: `Bearer ${adminToken}` },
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

test("register requires lowercase letters and a special character", async () => {
  const cases = [
    { password: "STRONGPASS123!", message: "Add at least one lowercase letter" },
    { password: "StrongPass123", message: "Add at least one special character" },
  ];

  for (const [index, { password, message }] of cases.entries()) {
    const response = await call("/api/auth/register", json({
      name: "Secure User",
      email: `secure-${index}@example.com`,
      password,
    }));
    const body = await response.json();
    assert.equal(response.status, 400);
    assert.equal(body.errors.password, message);
  }
});

test("register rejects passwords exceeding 72 UTF-8 bytes", async () => {
  const res = await call("/api/auth/register", json({
    name: "Hari",
    email: "byte-limit@example.com",
    password: `${"😀".repeat(40)}Aa1!`,
  }));
  const body = await res.json();
  assert.equal(res.status, 400);
  assert.equal(body.errors.password, "Password must be 72 bytes or fewer");
});

test("register preserves its response shape and sends email verification", async () => {
  const originalCreate = User.create;
  const originalEmployeeFindOne = Employee.findOne;
  const originalEmployeeCreate = Employee.create;
  const originalAuthTokenCreate = OneTimeAuthToken.create;
  const originalFetch = globalThis.fetch;
  const originalResendKey = process.env.RESEND_API_KEY;
  const originalEmailFrom = process.env.EMAIL_FROM;
  let createdEmployee;
  process.env.RESEND_API_KEY = "test-resend-key";
  process.env.EMAIL_FROM = "PulseWork <no-reply@example.com>";
  let verificationRecord;
  let sentEmail;
  globalThis.fetch = async (input, options) => {
    if (String(input) === "https://api.resend.com/emails") {
      sentEmail = { url: String(input), options };
      return new Response(null, { status: 200 });
    }
    return originalFetch(input, options);
  };
  User.create = async (input) => {
    const data = Array.isArray(input) ? input[0] : input;
    const record = {
      id: "64b000000000000000000003",
      _id: "64b000000000000000000003",
      role: "user",
      name: data.name,
      email: data.email,
      emailVerified: false,
      toJSON() {
        return { id: this.id, role: this.role, name: this.name, email: this.email };
      },
    };
    return Array.isArray(input) ? [record] : record;
  };
  Employee.findOne = () => resolvedQuery(null);
  Employee.create = async (input) => {
    const data = Array.isArray(input) ? input[0] : input;
    createdEmployee = data;
    return input;
  };
  OneTimeAuthToken.create = async (documents) => {
    verificationRecord = documents[0];
    return documents;
  };

  try {
    const response = await call("/api/auth/register", json({
      name: "Register User",
      email: "register@example.com",
      password: "StrongPass123!",
    }));
    assert.equal(response.status, 201);
    const body = await response.json();
    expect(Object.keys(body).sort()).toEqual(["token", "user"]);
    const payload = jwt.verify(body.token, process.env.JWT_SECRET, {
      issuer: JWT_ISSUER,
      audience: JWT_AUDIENCE,
    });
    assert.equal(payload.sub, "64b000000000000000000003");
    expect(response.headers.getSetCookie()).toEqual([]);
    assert.equal(verificationRecord.purpose, "email_verification");
    assert.equal(sentEmail.url, "https://api.resend.com/emails");
    assert.match(JSON.parse(sentEmail.options.body).text, /verify-email\?token=/);
    assert.equal(createdEmployee.status, "inactive");
    assert.equal(createdEmployee.onboardingStatus, "pending");
    assert.equal(String(createdEmployee.userId), "64b000000000000000000003");
  } finally {
    User.create = originalCreate;
    Employee.findOne = originalEmployeeFindOne;
    Employee.create = originalEmployeeCreate;
    OneTimeAuthToken.create = originalAuthTokenCreate;
    globalThis.fetch = originalFetch;
    if (originalResendKey === undefined) delete process.env.RESEND_API_KEY;
    else process.env.RESEND_API_KEY = originalResendKey;
    if (originalEmailFrom === undefined) delete process.env.EMAIL_FROM;
    else process.env.EMAIL_FROM = originalEmailFrom;
  }
});

test("register auto-verifies and signs in when email delivery is not configured", async () => {
  const originalCreate = User.create;
  const originalEmployeeFindOne = Employee.findOne;
  const originalEmployeeCreate = Employee.create;
  const originalRefreshCreate = RefreshToken.create;
  const originalResendKey = process.env.RESEND_API_KEY;
  const originalEmailFrom = process.env.EMAIL_FROM;
  delete process.env.RESEND_API_KEY;
  delete process.env.EMAIL_FROM;

  let createdUserInput;
  User.create = async (input) => {
    const data = Array.isArray(input) ? input[0] : input;
    createdUserInput = data;
    const record = {
      id: "64b000000000000000000099",
      _id: "64b000000000000000000099",
      role: "user",
      name: data.name,
      email: data.email,
      emailVerified: data.emailVerified,
      toJSON() {
        return {
          id: this.id,
          role: this.role,
          name: this.name,
          email: this.email,
          emailVerified: this.emailVerified,
        };
      },
    };
    return Array.isArray(input) ? [record] : record;
  };
  Employee.findOne = () => resolvedQuery(null);
  Employee.create = async (input) => input;
  RefreshToken.create = async (docs) => docs;

  try {
    const response = await call("/api/auth/register", json({
      name: "Dhanabalan",
      email: "dhan@gmail.com",
      password: "StrongPass123!",
    }));
    assert.equal(response.status, 201);
    assert.equal(createdUserInput.emailVerified, true);
    const body = await response.json();
    assert.equal(body.user.emailVerified, true);
    assert.ok(body.token);
    assert.equal(response.headers.getSetCookie().length, 2);
  } finally {
    User.create = originalCreate;
    Employee.findOne = originalEmployeeFindOne;
    Employee.create = originalEmployeeCreate;
    RefreshToken.create = originalRefreshCreate;
    if (originalResendKey === undefined) delete process.env.RESEND_API_KEY;
    else process.env.RESEND_API_KEY = originalResendKey;
    if (originalEmailFrom === undefined) delete process.env.EMAIL_FROM;
    else process.env.EMAIL_FROM = originalEmailFrom;
  }
});

test("registration links an existing employee with the same email", async () => {
  const originalUserCreate = User.create;
  const originalEmployeeFindOne = Employee.findOne;
  const originalEmployeeCreate = Employee.create;
  const originalAuthTokenCreate = OneTimeAuthToken.create;
  const originalFetch = globalThis.fetch;
  const originalResendKey = process.env.RESEND_API_KEY;
  const originalEmailFrom = process.env.EMAIL_FROM;
  process.env.RESEND_API_KEY = "test-resend-key";
  process.env.EMAIL_FROM = "PulseWork <no-reply@example.com>";
  globalThis.fetch = async (input, options) => String(input) === "https://api.resend.com/emails"
    ? new Response(null, { status: 200 })
    : originalFetch(input, options);
  const linkedUserId = "64b000000000000000000016";
  let savedEmployee;
  const employee = {
    userId: null,
    save: async (options) => { savedEmployee = { userId: employee.userId, options }; },
  };
  User.create = async (input) => {
    const data = Array.isArray(input) ? input[0] : input;
    const record = {
      id: linkedUserId,
      _id: linkedUserId,
      role: "user",
      name: data.name,
      email: data.email,
    };
    return Array.isArray(input) ? [record] : record;
  };
  Employee.findOne = () => resolvedQuery(employee);
  Employee.create = async () => {
    throw new Error("An existing matching employee should be linked, not duplicated");
  };
  OneTimeAuthToken.create = async () => [{}];

  try {
    const response = await call("/api/auth/register", json({
      name: "Existing Employee",
      email: "existing-employee@example.com",
      password: "StrongPass123!",
    }));
    assert.equal(response.status, 201);
    assert.equal(String(savedEmployee.userId), linkedUserId);
    assert.ok(savedEmployee.options);
  } finally {
    User.create = originalUserCreate;
    Employee.findOne = originalEmployeeFindOne;
    Employee.create = originalEmployeeCreate;
    OneTimeAuthToken.create = originalAuthTokenCreate;
    globalThis.fetch = originalFetch;
    if (originalResendKey === undefined) delete process.env.RESEND_API_KEY;
    else process.env.RESEND_API_KEY = originalResendKey;
    if (originalEmailFrom === undefined) delete process.env.EMAIL_FROM;
    else process.env.EMAIL_FROM = originalEmailFrom;
  }
});

test("login rejects bad input (400)", async () => {
  const res = await call("/api/auth/login", json({ email: "nope", password: "1" }));
  assert.equal(res.status, 400);
});

test("logout revokes only its token across protected endpoints", async () => {
  const originalFindOne = User.findOne;
  const originalExists = RevokedToken.exists;
  const originalUpdateOne = RevokedToken.updateOne;
  const originalRefreshCreate = RefreshToken.create;
  const originalRefreshUpdateMany = RefreshToken.updateMany;
  const mockUser = {
    id: "64b000000000000000000002",
    role: "user",
    email: "login@example.com",
    name: "Login User",
    password: bcrypt.hashSync("StrongPass123", 12),
  };
  const revoked = new Map();
  User.findOne = () => ({ select: async () => mockUser });
  RefreshToken.create = async () => ({});
  RefreshToken.updateMany = async () => ({ acknowledged: true });
  RevokedToken.exists = async ({ tokenHash }) => revoked.has(tokenHash) ? { tokenHash } : null;
  RevokedToken.updateOne = async (filter, update, options) => {
    assert.equal(options.upsert, true);
    revoked.set(filter.tokenHash, update.$setOnInsert);
    return { acknowledged: true };
  };

  try {
    const loginResponse = await call("/api/auth/login", json({ email: mockUser.email, password: "StrongPass123" }));
    assert.equal(loginResponse.status, 200);
    const loginBody = await loginResponse.json();
    expect(Object.keys(loginBody).sort()).toEqual(["token", "user"]);
    const loginPayload = jwt.verify(loginBody.token, process.env.JWT_SECRET, {
      issuer: JWT_ISSUER,
      audience: JWT_AUDIENCE,
    });
    assert.equal(loginPayload.sub, mockUser.id);
    assert.ok(loginPayload.jti);
    const loginCookies = loginResponse.headers.getSetCookie();
    assert.equal(loginCookies.length, 2);
    assert.match(loginCookies[0], /HttpOnly/i);
    assert.match(loginCookies[0], /SameSite=Lax/i);
    assert.doesNotMatch(loginCookies[1], /HttpOnly/i);

    const secondUserToken = signTestToken(
      { sub: "64b000000000000000000003", role: "user" },
      { expiresIn: "1h" }
    );
    const profileBeforeLogout = await call("/api/auth/me", {
      headers: { Authorization: `Bearer ${loginBody.token}` },
    });
    assert.equal(profileBeforeLogout.status, 200);

    const logoutResponse = await call("/api/auth/logout", {
      method: "POST",
      headers: { Authorization: `Bearer ${loginBody.token}` },
    });
    assert.equal(logoutResponse.status, 200);
    expect(await logoutResponse.json()).toEqual({
      message: "Logged out. Access token revoked.",
    });

    const repeatedLogoutResponse = await call("/api/auth/logout", {
      method: "POST",
      headers: { Authorization: `Bearer ${loginBody.token}` },
    });
    assert.equal(repeatedLogoutResponse.status, 401);

    const storedRecord = revoked.get(hashAccessToken(loginBody.token));
    assert.ok(storedRecord);
    assert.equal(storedRecord.userId, mockUser.id);
    assert.equal(storedRecord.expiresAt.getTime(), loginPayload.exp * 1000);
    assert.equal(JSON.stringify(storedRecord).includes(loginBody.token), false);

    for (const path of ["/api/auth/me", "/api/tasks?scope=mine", "/api/admin/users"]) {
      const reusedTokenResponse = await call(path, {
        headers: { Authorization: `Bearer ${loginBody.token}` },
      });
      assert.equal(reusedTokenResponse.status, 401, `${path} should reject a revoked token`);
    }

    const independentSessionResponse = await call("/api/auth/me", {
      headers: { Authorization: `Bearer ${secondUserToken}` },
    });
    assert.equal(independentSessionResponse.status, 200);

    const newLoginResponse = await call("/api/auth/login", json({ email: mockUser.email, password: "StrongPass123" }));
    assert.equal(newLoginResponse.status, 200);
    const newToken = (await newLoginResponse.json()).token;
    assert.notEqual(newToken, loginBody.token);
    assert.equal((await call("/api/auth/me", {
      headers: { Authorization: `Bearer ${newToken}` },
    })).status, 200);
  } finally {
    User.findOne = originalFindOne;
    RevokedToken.exists = originalExists;
    RevokedToken.updateOne = originalUpdateOne;
    RefreshToken.create = originalRefreshCreate;
    RefreshToken.updateMany = originalRefreshUpdateMany;
  }
});

test("refresh endpoint enforces double-submit CSRF validation", async () => {
  const missingCsrf = await call("/api/auth/refresh", { method: "POST" });
  assert.equal(missingCsrf.status, 403);

  const noRefreshCookie = await call("/api/auth/refresh", {
    method: "POST",
    headers: {
      Cookie: "pulsework_csrf=test-csrf-token",
      "X-CSRF-Token": "test-csrf-token",
    },
  });
  assert.equal(noRefreshCookie.status, 401);
  assert.equal(noRefreshCookie.headers.getSetCookie().length, 2);
});

test("email verification token can be consumed only once", async () => {
  const originalTokenFindOne = OneTimeAuthToken.findOne;
  const originalUserFindById = User.findById;
  const tokenRecord = {
    userId: "64b000000000000000000001",
    purpose: "email_verification",
    usedAt: null,
    save: async () => {},
  };
  const userRecord = {
    emailVerified: false,
    save: async () => {},
  };
  OneTimeAuthToken.findOne = () => ({
    session: async () => tokenRecord.usedAt ? null : tokenRecord,
  });
  User.findById = () => ({ session: async () => userRecord });

  try {
    const first = await call("/api/auth/verify-email", json({ token: "one-time-verification-token" }));
    assert.equal(first.status, 200);
    assert.equal(userRecord.emailVerified, true);
    assert.ok(tokenRecord.usedAt);

    const reused = await call("/api/auth/verify-email", json({ token: "one-time-verification-token" }));
    assert.equal(reused.status, 400);
  } finally {
    OneTimeAuthToken.findOne = originalTokenFindOne;
    User.findById = originalUserFindById;
  }
});

test("password reset is single-use and invalidates prior sessions", async () => {
  const originalTokenFindOne = OneTimeAuthToken.findOne;
  const originalTokenUpdateMany = OneTimeAuthToken.updateMany;
  const originalUserFindById = User.findById;
  const originalRefreshUpdateMany = RefreshToken.updateMany;
  const tokenRecord = {
    userId: "64b000000000000000000001",
    purpose: "password_reset",
    usedAt: null,
    save: async () => {},
  };
  const userRecord = {
    tokenVersion: 4,
    password: "old-password-hash",
    save: async () => {},
  };
  let sessionsRevoked = false;
  OneTimeAuthToken.findOne = () => ({
    session: async () => tokenRecord.usedAt ? null : tokenRecord,
  });
  OneTimeAuthToken.updateMany = async () => ({ acknowledged: true });
  User.findById = () => ({ session: async () => userRecord });
  RefreshToken.updateMany = async () => {
    sessionsRevoked = true;
    return { acknowledged: true };
  };

  try {
    const first = await call("/api/auth/reset-password", json({
      token: "one-time-password-reset-token",
      password: "NewStrongPass123!",
    }));
    assert.equal(first.status, 200);
    assert.equal(userRecord.tokenVersion, 5);
    assert.notEqual(userRecord.password, "old-password-hash");
    assert.equal(sessionsRevoked, true);

    const reused = await call("/api/auth/reset-password", json({
      token: "one-time-password-reset-token",
      password: "NewStrongPass123!",
    }));
    assert.equal(reused.status, 400);
  } finally {
    OneTimeAuthToken.findOne = originalTokenFindOne;
    OneTimeAuthToken.updateMany = originalTokenUpdateMany;
    User.findById = originalUserFindById;
    RefreshToken.updateMany = originalRefreshUpdateMany;
  }
});

test("new invitees are verified, linked to an employee, and added to the invited team role", async () => {
  const originalInvitationFindOne = TeamInvitation.findOne;
  const originalUserFindOne = User.findOne;
  const originalUserCreate = User.create;
  const originalEmployeeFindOne = Employee.findOne;
  const originalEmployeeCreate = Employee.create;
  const originalTeamFindById = Team.findById;
  const originalRefreshCreate = RefreshToken.create;
  const invitation = {
    teamId: "64b000000000000000000020",
    email: "invitee@example.com",
    role: "manager",
    acceptedAt: null,
    save: async () => {},
  };
  const memberIds = [];
  const team = {
    members: { addToSet: (id) => memberIds.push(String(id)) },
    memberRoles: [],
    save: async () => {},
  };
  let createdUser;
  let createdEmployee;
  TeamInvitation.findOne = () => ({
    session: async () => invitation.acceptedAt ? null : invitation,
  });
  User.findOne = () => ({ session: async () => null });
  User.create = async (documents) => {
    createdUser = {
      _id: "64b000000000000000000021",
      id: "64b000000000000000000021",
      role: "user",
      name: documents[0].name,
      email: documents[0].email,
      emailVerified: documents[0].emailVerified,
      tokenVersion: 0,
    };
    return [createdUser];
  };
  Employee.findOne = () => resolvedQuery(null);
  Employee.create = async (documents) => {
    [createdEmployee] = documents;
    return documents;
  };
  Team.findById = () => ({ session: async () => team });
  RefreshToken.create = async () => [{}];

  try {
    const response = await call("/api/auth/invitations/accept", json({
      token: "team-invitation-secret-token",
      name: "Invitee",
      password: "StrongPass123!",
    }));
    assert.equal(response.status, 201);
    assert.equal(createdUser.emailVerified, true);
    assert.equal(createdEmployee.status, "inactive");
    assert.equal(String(createdEmployee.userId), createdUser.id);
    assert.deepEqual(memberIds, [createdUser.id]);
    assert.deepEqual(team.memberRoles.map(({ role }) => role), ["manager"]);
    assert.equal(invitation.acceptedAt instanceof Date, true);

    const reused = await call("/api/auth/invitations/accept", json({
      token: "team-invitation-secret-token",
      name: "Invitee",
      password: "StrongPass123!",
    }));
    assert.equal(reused.status, 400);
  } finally {
    TeamInvitation.findOne = originalInvitationFindOne;
    User.findOne = originalUserFindOne;
    User.create = originalUserCreate;
    Employee.findOne = originalEmployeeFindOne;
    Employee.create = originalEmployeeCreate;
    Team.findById = originalTeamFindById;
    RefreshToken.create = originalRefreshCreate;
  }
});

test("refresh token rotation succeeds once and reuse revokes its family", async () => {
  const originalRefreshFindOne = RefreshToken.findOne;
  const originalRefreshUpdateMany = RefreshToken.updateMany;
  const originalRefreshCreate = RefreshToken.create;
  const originalUserFindById = User.findById;
  const record = {
    userId: "64b000000000000000000001",
    familyId: "test-family",
    expiresAt: new Date(Date.now() + 60_000),
    usedAt: null,
    revokedAt: null,
    save: async () => {},
  };
  let familyRevoked = false;
  RefreshToken.findOne = () => ({ session: async () => record });
  RefreshToken.updateMany = async () => {
    familyRevoked = true;
    return { acknowledged: true };
  };
  RefreshToken.create = async () => [{}];
  User.findById = () => ({
    session: async () => ({
      id: record.userId,
      role: "user",
      emailVerified: true,
      isActive: true,
    }),
  });

  try {
    const first = await rotateRefreshToken("original-refresh-token");
    assert.equal(first.status, "rotated");
    assert.equal(first.familyId, "test-family");
    assert.equal(typeof first.token, "string");

    const reused = await rotateRefreshToken("original-refresh-token");
    assert.equal(reused.status, "reuse");
    assert.equal(familyRevoked, true);
  } finally {
    RefreshToken.findOne = originalRefreshFindOne;
    RefreshToken.updateMany = originalRefreshUpdateMany;
    RefreshToken.create = originalRefreshCreate;
    User.findById = originalUserFindById;
  }
});

test("unverified accounts and invalidated token versions cannot use access tokens", async () => {
  const originalFindById = User.findById;
  const unverifiedToken = signTestToken(
    { sub: "64b000000000000000000001", role: "user", tokenVersion: 0 },
    { expiresIn: "1h" }
  );
  const staleVersionToken = signTestToken(
    { sub: "64b000000000000000000001", role: "user", tokenVersion: 1 },
    { expiresIn: "1h" }
  );
  try {
    User.findById = (id) => ({
      select: async () => ({
        id: String(id),
        role: "user",
        isActive: true,
        emailVerified: false,
        tokenVersion: 0,
      }),
    });
    assert.equal((await call("/api/tasks", { headers: { Authorization: `Bearer ${unverifiedToken}` } })).status, 401);
    User.findById = (id) => ({
      select: async () => ({
        id: String(id),
        role: "user",
        isActive: true,
        emailVerified: true,
        tokenVersion: 2,
      }),
    });
    assert.equal((await call("/api/tasks", { headers: { Authorization: `Bearer ${staleVersionToken}` } })).status, 401);
  } finally {
    User.findById = originalFindById;
  }
});

test("revocation storage failures reject protected requests", async () => {
  const originalExists = RevokedToken.exists;
  RevokedToken.exists = async () => {
    throw new Error("database unavailable");
  };
  try {
    const response = await call("/api/tasks", { headers: authHeaders() });
    assert.equal(response.status, 503);
    expect(await response.json()).toEqual({ message: "Authentication service unavailable" });
  } finally {
    RevokedToken.exists = originalExists;
  }
});

test("state-changing requests accept bearer authentication without a CSRF token", async () => {
  const res = await call("/api/tasks", {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({}),
  });
  assert.equal(res.status, 400);
});

test("state-changing requests from the configured frontend accept bearer auth", async () => {
  const res = await call("/api/tasks", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
      Origin: "http://127.0.0.1:5173",
    },
    body: JSON.stringify({}),
  });
  assert.equal(res.status, 400);
});

test("AI description requires bearer authentication", async () => {
  const originalApiKey = process.env.GEMINI_API_KEY;
  delete process.env.GEMINI_API_KEY;
  try {
    const unauthenticated = await call("/api/ai/task-description", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ title: "Prepare project outline" }),
    });
    assert.equal(unauthenticated.status, 401);

    const authenticated = await call("/api/ai/task-description", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify({ title: "Prepare project outline" }),
    });
    assert.equal(authenticated.status, 503);
  } finally {
    if (originalApiKey === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = originalApiKey;
  }
});

test("AI description returns a clear response when Gemini is not configured", async () => {
  const originalApiKey = process.env.GEMINI_API_KEY;
  delete process.env.GEMINI_API_KEY;
  try {
    const res = await call("/api/ai/task-description", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ title: "Prepare project outline" }),
    });
    assert.equal(res.status, 503);
    expect(await res.json()).toEqual({ message: "AI descriptions are not configured" });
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
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ title: "Prepare project outline", context: "Include milestones" }),
    });
    assert.equal(res.status, 200);
    expect(await res.json()).toEqual({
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
    expect((await res.json()).plan).toEqual(suggestedPlan);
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

test("AI daily quota denies excess calls and records the denial", async () => {
  const originalFindOneAndUpdate = AIDailyUsage.findOneAndUpdate;
  const originalUpdateOne = AIDailyUsage.updateOne;
  const originalLogCreate = AIUsageLog.create;
  let decrement;
  let loggedUsage;
  AIDailyUsage.findOneAndUpdate = async () => ({ _id: "quota-row", count: 51 });
  AIDailyUsage.updateOne = async (...args) => {
    decrement = args;
    return { acknowledged: true };
  };
  AIUsageLog.create = async (entry) => {
    loggedUsage = entry;
    return entry;
  };

  try {
    const response = await call("/api/ai/task-description", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ title: "Plan the release" }),
    });
    assert.equal(response.status, 429);
    assert.equal(loggedUsage.operation, "task-description");
    assert.equal(loggedUsage.statusCode, 429);
    assert.equal(decrement[1].$inc.count, -1);
  } finally {
    AIDailyUsage.findOneAndUpdate = originalFindOneAndUpdate;
    AIDailyUsage.updateOne = originalUpdateOne;
    AIUsageLog.create = originalLogCreate;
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
  const originalCountDocuments = Task.countDocuments;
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
      sort() { return this; },
      skip() { return this; },
      limit: async () => [],
    };
  };
  Task.countDocuments = async () => 0;
  Task.findOne = async (filter) => {
    assert.deepEqual(filter.teamId, { $in: ["64b000000000000000000008"] });
    return null;
  };
  const headers = {
    Authorization: `Bearer ${token}`,
    "Content-Type": "application/json",
  };

  try {
    const listResponse = await call("/api/tasks", { headers });
    assert.equal(listResponse.status, 200);
    expect((await listResponse.json()).tasks).toEqual([]);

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
    Task.countDocuments = originalCountDocuments;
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
    headers: {},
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

test("updateTask notifies new and previous assignees, enforces team membership, and dedupes re-completion by eventKey", async () => {
  const originalTeamDistinct = Team.distinct;
  const originalTeamFindById = Team.findById;
  const originalEmployeeFindOne = Employee.findOne;
  const originalEmployeeFindById = Employee.findById;
  const originalUserFindById = User.findById;
  const originalTaskFindOne = Task.findOne;
  const originalTaskFindOneAndUpdate = Task.findOneAndUpdate;
  const originalNotificationUpdateOne = Notification.updateOne;

  const adminId = "64b000000000000000000004";
  const adminToken = signTestToken({ sub: adminId, role: "admin" }, { expiresIn: "1h" });
  const teamId = "64b000000000000000000008";
  const taskId = "64b000000000000000000014";
  const prevEmployeeId = "64b000000000000000000013";
  const nextEmployeeId = "64b000000000000000000019";
  const prevUserId = "64b000000000000000000001";
  const nextUserId = "64b000000000000000000002";
  const outsiderEmployeeId = "64b000000000000000000029";
  const outsiderUserId = "64b000000000000000000009";

  const notificationCalls = [];
  let completionTick = 1_700_000_000_000;
  const currentTask = {
    _id: taskId,
    id: taskId,
    title: "Deploy release",
    teamId,
    createdBy: adminId,
    assignedTo: prevEmployeeId,
    status: "In Progress",
    assignmentVersion: 1,
    dueTimezone: "Asia/Kolkata",
  };
  const teamDoc = {
    _id: teamId,
    createdBy: adminId,
    members: [adminId, prevUserId, nextUserId],
    memberRoles: [{ userId: adminId, role: "owner" }],
    reviewEnabled: false,
    timeZone: "Asia/Kolkata",
  };
  const employeesById = {
    [prevEmployeeId]: { _id: prevEmployeeId, userId: prevUserId, name: "Arun", status: "active" },
    [nextEmployeeId]: { _id: nextEmployeeId, userId: nextUserId, name: "Meera", status: "active" },
    [outsiderEmployeeId]: { _id: outsiderEmployeeId, userId: outsiderUserId, name: "Outsider", status: "active" },
  };

  Team.distinct = async () => [teamId];
  Team.findById = () => resolvedQuery(teamDoc);
  Employee.findOne = (filter) => resolvedQuery(
    filter._id ? employeesById[String(filter._id)] || null : null
  );
  Employee.findById = (id) => resolvedQuery(employeesById[String(id)] || null);
  User.findById = (id) => resolvedQuery({
    id: String(id),
    _id: String(id),
    role: String(id) === adminId ? "admin" : "user",
    isActive: true,
    email: "user@example.com",
  });
  Task.findOne = () => resolvedQuery({ ...currentTask });
  Task.findOneAndUpdate = async (_filter, update) => {
    Object.assign(currentTask, update.$set);
    completionTick += 1000;
    return {
      ...currentTask,
      completedAt: update.$set.completedAt ? new Date(completionTick) : null,
      updatedAt: new Date(completionTick),
      populate: async function () {},
      toJSON() { return { id: this.id, status: this.status, assignedTo: this.assignedTo }; },
    };
  };
  Notification.updateOne = async (filter, _update, options) => {
    notificationCalls.push({ filter, options });
    return { acknowledged: true };
  };

  try {
    // Reassigning rejects non-team members
    const outsiderRes = await call(`/api/tasks/${taskId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ assignedTo: outsiderEmployeeId }),
    });
    assert.equal(outsiderRes.status, 400);

    // Reassigning between team members notifies both old and new assignees in transaction
    const reassignRes = await call(`/api/tasks/${taskId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ assignedTo: nextEmployeeId }),
    });
    assert.equal(reassignRes.status, 200);
    assert.equal(currentTask.assignmentVersion, 2);
    const unassignedNotice = notificationCalls.find((c) => c.filter.type === "task_unassigned");
    const assignedNotice = notificationCalls.find((c) => c.filter.type === "task_assigned");
    assert.equal(unassignedNotice.filter.userId, prevUserId);
    assert.equal(unassignedNotice.filter.eventKey, `unassignment:2:${prevUserId}`);
    assert.ok(unassignedNotice.options.session);
    assert.equal(assignedNotice.filter.userId, nextUserId);
    assert.equal(assignedNotice.filter.eventKey, `assignment:2:${nextUserId}`);
    assert.ok(assignedNotice.options.session);

    // Complete -> reopen -> re-complete creates distinct completion eventKeys
    notificationCalls.length = 0;
    assert.equal((await call(`/api/tasks/${taskId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ status: "Completed" }),
    })).status, 200);
    assert.equal((await call(`/api/tasks/${taskId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ status: "In Progress" }),
    })).status, 200);
    assert.equal((await call(`/api/tasks/${taskId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ status: "Completed" }),
    })).status, 200);
    const completionKeys = notificationCalls
      .filter((c) => c.filter.type === "task_completed" && c.filter.userId === nextUserId)
      .map((c) => c.filter.eventKey);
    assert.equal(completionKeys.length, 2);
    assert.notEqual(completionKeys[0], completionKeys[1]);
  } finally {
    Team.distinct = originalTeamDistinct;
    Team.findById = originalTeamFindById;
    Employee.findOne = originalEmployeeFindOne;
    Employee.findById = originalEmployeeFindById;
    User.findById = originalUserFindById;
    Task.findOne = originalTaskFindOne;
    Task.findOneAndUpdate = originalTaskFindOneAndUpdate;
    Notification.updateOne = originalNotificationUpdateOne;
  }
});

test("deleteTask deletes DB records and notifications first, then cleans Cloudinary with error catch", async () => {
  const originalTeamDistinct = Team.distinct;
  const originalTeamFindById = Team.findById;
  const originalTaskFindOne = Task.findOne;
  const originalTaskDelete = Task.findOneAndDelete;
  const originalNotificationDeleteMany = Notification.deleteMany;
  const originalCommentDeleteMany = Comment.deleteMany;
  const originalDestroy = cloudinary.uploader.destroy;
  const originalCloudEnv = {
    CLOUDINARY_CLOUD_NAME: process.env.CLOUDINARY_CLOUD_NAME,
    CLOUDINARY_API_KEY: process.env.CLOUDINARY_API_KEY,
    CLOUDINARY_API_SECRET: process.env.CLOUDINARY_API_SECRET,
  };

  process.env.CLOUDINARY_CLOUD_NAME = "demo";
  process.env.CLOUDINARY_API_KEY = "key";
  process.env.CLOUDINARY_API_SECRET = "secret";

  const order = [];
  const taskId = "64b000000000000000000014";
  const teamId = "64b000000000000000000008";
  const taskRecord = {
    _id: taskId,
    id: taskId,
    title: "Cleanup task",
    teamId,
    createdBy: "64b000000000000000000001",
    imagePublicId: "pulsework/tasks/sample",
    imageResourceType: "image",
  };
  Team.distinct = async () => [teamId];
  Team.findById = () => resolvedQuery({ _id: teamId, createdBy: "64b000000000000000000004" });
  Task.findOne = () => resolvedQuery(taskRecord);
  Task.findOneAndDelete = async (filter, options) => {
    assert.ok(options.session);
    assert.equal(String(filter._id), taskId);
    order.push("db:task");
    return taskRecord;
  };
  Notification.deleteMany = async (filter, options) => {
    assert.ok(options.session);
    assert.equal(String(filter.taskId), taskId);
    order.push("db:notifications");
    return { deletedCount: 2 };
  };
  Comment.deleteMany = async (filter, options) => {
    assert.ok(options.session);
    assert.equal(String(filter.taskId), taskId);
    order.push("db:comments");
    return { deletedCount: 1 };
  };
  cloudinary.uploader.destroy = async (publicId) => {
    assert.equal(publicId, "pulsework/tasks/sample");
    order.push("cloudinary:destroy");
    throw new Error("Cloudinary outage");
  };

  try {
    const response = await call(`/api/tasks/${taskId}`, {
      method: "DELETE",
      headers: authHeaders(),
    });
    assert.equal(response.status, 200);
    expect(await response.json()).toEqual({ message: "Task deleted" });
    assert.equal(order[0], "db:task");
    assert.ok(order.includes("db:notifications"));
    assert.ok(order.includes("db:comments"));
    assert.equal(order[order.length - 1], "cloudinary:destroy");
  } finally {
    Team.distinct = originalTeamDistinct;
    Team.findById = originalTeamFindById;
    Task.findOne = originalTaskFindOne;
    Task.findOneAndDelete = originalTaskDelete;
    Notification.deleteMany = originalNotificationDeleteMany;
    Comment.deleteMany = originalCommentDeleteMany;
    cloudinary.uploader.destroy = originalDestroy;
    for (const [key, value] of Object.entries(originalCloudEnv)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
});

test("POST /api/auth/refresh rotates cookies and revokes the family on reuse", async () => {
  const originalRefreshFindOne = RefreshToken.findOne;
  const originalRefreshCreate = RefreshToken.create;
  const originalRefreshUpdateMany = RefreshToken.updateMany;
  const originalUserFindById = User.findById;
  const { hashRefreshToken } = await import("../services/refreshTokens.js");

  const stored = new Map();
  let revokedFamily = null;
  const rawInitial = "initial-refresh-token-value";
  stored.set(hashRefreshToken(rawInitial), {
    userId: "64b000000000000000000001",
    familyId: "family-http-1",
    expiresAt: new Date(Date.now() + 60_000),
    usedAt: null,
    revokedAt: null,
    save: async () => {},
  });

  RefreshToken.findOne = ({ tokenHash }) => ({ session: async () => stored.get(tokenHash) || null });
  RefreshToken.create = async (docs) => {
    for (const doc of docs) {
      stored.set(doc.tokenHash, { ...doc, usedAt: null, revokedAt: null, save: async () => {} });
    }
    return docs;
  };
  RefreshToken.updateMany = async (filter) => {
    revokedFamily = filter.familyId;
    return { acknowledged: true };
  };
  User.findById = () => ({
    session: async () => ({
      id: "64b000000000000000000001",
      _id: "64b000000000000000000001",
      role: "user",
      name: "Arun",
      email: "arun@example.com",
      emailVerified: true,
      isActive: true,
      tokenVersion: 0,
      toJSON() { return { id: this.id, role: this.role, name: this.name, email: this.email }; },
    }),
  });

  try {
    const first = await call("/api/auth/refresh", {
      method: "POST",
      headers: {
        Cookie: `pulsework_refresh=${rawInitial}; pulsework_csrf=csrf-1`,
        "X-CSRF-Token": "csrf-1",
      },
    });
    assert.equal(first.status, 200);
    const firstBody = await first.json();
    assert.ok(firstBody.token);
    const setCookies = first.headers.getSetCookie();
    assert.equal(setCookies.length, 2);
    assert.match(setCookies[0], /^pulsework_refresh=/);
    assert.match(setCookies[0], /HttpOnly/i);
    assert.match(setCookies[0], /SameSite=Lax/i);

    // Replaying the rotated token triggers reuse detection and family revocation
    const replay = await call("/api/auth/refresh", {
      method: "POST",
      headers: {
        Cookie: `pulsework_refresh=${rawInitial}; pulsework_csrf=csrf-1`,
        "X-CSRF-Token": "csrf-1",
      },
    });
    assert.equal(replay.status, 401);
    assert.equal(revokedFamily, "family-http-1");
  } finally {
    RefreshToken.findOne = originalRefreshFindOne;
    RefreshToken.create = originalRefreshCreate;
    RefreshToken.updateMany = originalRefreshUpdateMany;
    User.findById = originalUserFindById;
  }
});

test("forgot-password creates a 30-minute hashed token and returns 202 without leaking account existence", async () => {
  const originalUserFindOne = User.findOne;
  const originalTokenCreate = OneTimeAuthToken.create;
  const originalFetch = globalThis.fetch;
  const originalResendKey = process.env.RESEND_API_KEY;
  const originalEmailFrom = process.env.EMAIL_FROM;
  process.env.RESEND_API_KEY = "test-resend-key";
  process.env.EMAIL_FROM = "PulseWork <no-reply@example.com>";

  let createdTokenDoc;
  let emailedText = "";
  User.findOne = async ({ email }) => (
    email === "arun@example.com" ? { _id: "64b000000000000000000001", email } : null
  );
  OneTimeAuthToken.create = async (doc) => {
    createdTokenDoc = doc;
    return doc;
  };
  globalThis.fetch = async (input, options) => {
    if (String(input) === "https://api.resend.com/emails") {
      emailedText = JSON.parse(options.body).text;
      return new Response(null, { status: 200 });
    }
    return originalFetch(input, options);
  };

  try {
    const unknownRes = await call("/api/auth/forgot-password", json({ email: "missing@example.com" }));
    assert.equal(unknownRes.status, 202);
    assert.equal(createdTokenDoc, undefined);

    const before = Date.now();
    const knownRes = await call("/api/auth/forgot-password", json({ email: "arun@example.com" }));
    assert.equal(knownRes.status, 202);
    assert.equal(createdTokenDoc.purpose, "password_reset");
    const ttlMs = createdTokenDoc.expiresAt.getTime() - before;
    assert.ok(ttlMs >= 29 * 60 * 1000 && ttlMs <= 31 * 60 * 1000);
    assert.match(emailedText, /reset-password\?token=/);
    const rawToken = emailedText.split("token=")[1];
    assert.notEqual(createdTokenDoc.tokenHash, rawToken);
  } finally {
    User.findOne = originalUserFindOne;
    OneTimeAuthToken.create = originalTokenCreate;
    globalThis.fetch = originalFetch;
    if (originalResendKey === undefined) delete process.env.RESEND_API_KEY;
    else process.env.RESEND_API_KEY = originalResendKey;
    if (originalEmailFrom === undefined) delete process.env.EMAIL_FROM;
    else process.env.EMAIL_FROM = originalEmailFrom;
  }
});

test("Vercel serverless handler initializes once and serves Express routes", async () => {
  const originalConnect = mongoose.connect;
  const originalMongoUri = process.env.MONGODB_URI;
  let connectCalls = 0;
  mongoose.connect = async () => {
    connectCalls += 1;
    return mongoose;
  };
  process.env.MONGODB_URI = "mongodb://127.0.0.1:27017/pulsework";

  const { default: vercelHandler } = await import("../api/index.js");
  const serverlessServer = createServer(vercelHandler);
  await new Promise((resolve) => serverlessServer.listen(0, "127.0.0.1", resolve));
  const serverlessBase = `http://127.0.0.1:${serverlessServer.address().port}`;

  try {
    const first = await fetch(`${serverlessBase}/api/health/live`);
    const second = await fetch(`${serverlessBase}/api/health/live`);
    assert.equal(first.status, 200);
    assert.equal(second.status, 200);
    expect(await first.json()).toEqual({ status: "live" });
    assert.equal(connectCalls, 1);
  } finally {
    await new Promise((resolve) => serverlessServer.close(resolve));
    mongoose.connect = originalConnect;
    if (originalMongoUri === undefined) delete process.env.MONGODB_URI;
    else process.env.MONGODB_URI = originalMongoUri;
  }
});
