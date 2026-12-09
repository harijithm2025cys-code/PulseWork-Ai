import { expect, test, beforeAll as before, afterAll as after, beforeEach } from "@jest/globals";
import { closeLogger } from "../config/logger.js";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import bcrypt from "bcryptjs";
import mongoose from "mongoose";
import { MongoMemoryReplSet } from "mongodb-memory-server";
import ActivityLog from "../model/ActivityLog.js";
import Employee from "../model/employee.js";
import Notification from "../model/Notification.js";
import Project from "../model/Project.js";
import RefreshToken from "../model/RefreshToken.js";
import Task from "../model/Task.js";
import Team from "../model/Team.js";
import User from "../model/User.js";
import { scanDueTasks } from "../jobs/notificationJobs.js";

process.env.JWT_SECRET = "test_secret_test_secret_test_secret_123";
process.env.CORS_ORIGINS = "http://localhost:5173";
process.env.BCRYPT_COST = "10";
process.env.RESEND_API_KEY = "test-resend-key";
process.env.EMAIL_FROM = "PulseWork <no-reply@example.com>";
delete process.env.MONGO_URI;
delete process.env.MONGODB_USERNAME;
delete process.env.MONGODB_PASSWORD;

const { default: app } = await import("../app.js");

let replSet;
let server;
let base;
let originalFetch;

before(async () => {
  originalFetch = globalThis.fetch;
  globalThis.fetch = async (input, options) => {
    if (String(input) === "https://api.resend.com/emails") {
      return new Response(null, { status: 200 });
    }
    return originalFetch(input, options);
  };

  replSet = await MongoMemoryReplSet.create({
    replSet: { count: 1 },
    ...(existsSync("/usr/bin/mongod") ? { binary: { systemBinary: "/usr/bin/mongod" } } : {}),
  });
  await mongoose.connect(replSet.getUri("pulsework_integration_test"));
  await Promise.all([
    User.init(),
    Employee.init(),
    Team.init(),
    Project.init(),
    Task.init(),
    Notification.init(),
    RefreshToken.init(),
    ActivityLog.init(),
  ]);

  server = await new Promise((resolve) => {
    const instance = app.listen(0, "127.0.0.1", () => resolve(instance));
  });
  base = `http://127.0.0.1:${server.address().port}`;
});

beforeEach(async () => {
  await mongoose.connection.db.dropDatabase();
});

after(async () => {
  globalThis.fetch = originalFetch;
  if (server) await new Promise((resolve) => server.close(resolve));
  await mongoose.disconnect();
  if (replSet) await replSet.stop();
  await closeLogger();
});

const call = (path, opts = {}) => fetch(`${base}${path}`, opts);

async function createVerifiedUser({ name, email, role = "user", password = "StrongPass123!" }) {
  const hash = await bcrypt.hash(password, 10);
  const user = await User.create({
    name,
    email: email.toLowerCase(),
    password: hash,
    role,
    emailVerified: true,
    isActive: true,
  });
  const loginRes = await call("/api/auth/login", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, password }),
  });
  assert.equal(loginRes.status, 200);
  const body = await loginRes.json();
  return { user, token: body.token, cookies: loginRes.headers.getSetCookie() };
}

test("onboarding registration auto-links existing employee and creates pending employee otherwise", async () => {
  await Employee.create({
    name: "Maya",
    email: "maya@example.com",
    department: "Engineering",
    designation: "Engineer",
    role: "Engineer",
    status: "active",
  });

  const mayaRes = await call("/api/auth/register", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name: "Maya", email: "maya@example.com", password: "StrongPass123!" }),
  });
  assert.equal(mayaRes.status, 201);
  const mayaBody = await mayaRes.json();
  const mayaEmployees = await Employee.find({ email: "maya@example.com" });
  assert.equal(mayaEmployees.length, 1);
  assert.equal(String(mayaEmployees[0].userId), mayaBody.user.id);
  assert.equal(mayaEmployees[0].status, "active");

  const noahRes = await call("/api/auth/register", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name: "Noah", email: "noah@example.com", password: "StrongPass123!" }),
  });
  assert.equal(noahRes.status, 201);
  const noahBody = await noahRes.json();
  const noahEmployee = await Employee.findOne({ email: "noah@example.com" });
  assert.equal(String(noahEmployee.userId), noahBody.user.id);
  assert.equal(noahEmployee.status, "inactive");
  assert.equal(noahEmployee.onboardingStatus, "pending");
});

test("task assignment, status transitions, reopen notifications, and 403/404 permissions run transactionally", async () => {
  const admin = await createVerifiedUser({ name: "Admin", email: "admin@example.com", role: "admin" });
  const dev1 = await createVerifiedUser({ name: "Dev One", email: "dev1@example.com" });
  const dev2 = await createVerifiedUser({ name: "Dev Two", email: "dev2@example.com" });
  const outsider = await createVerifiedUser({ name: "Outsider", email: "outsider@example.com" });

  const emp1 = await Employee.create({
    name: "Dev One",
    email: "dev1@example.com",
    department: "Engineering",
    designation: "Developer",
    role: "Developer",
    status: "active",
    userId: dev1.user._id,
  });
  const emp2 = await Employee.create({
    name: "Dev Two",
    email: "dev2@example.com",
    department: "Engineering",
    designation: "Developer",
    role: "Developer",
    status: "active",
    userId: dev2.user._id,
  });

  const teamRes = await call("/api/teams", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${admin.token}` },
    body: JSON.stringify({
      name: "Core Platform",
      timeZone: "Asia/Kolkata",
      members: [
        { userId: String(dev1.user._id), role: "member" },
        { userId: String(dev2.user._id), role: "member" },
      ],
    }),
  });
  assert.equal(teamRes.status, 201);
  const { team } = await teamRes.json();

  // Regular member cannot assign tasks (403)
  const memberAssignRes = await call("/api/tasks", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${dev1.token}` },
    body: JSON.stringify({
      title: "Unauthorized assign",
      description: "Attempting to assign without manager permissions.",
      teamId: team.id,
      assignedTo: String(emp2._id),
      priority: "Medium",
      dueDate: "2026-12-20",
    }),
  });
  assert.equal(memberAssignRes.status, 403);

  // Admin creates and assigns task to Dev One
  const createRes = await call("/api/tasks", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${admin.token}` },
    body: JSON.stringify({
      title: "Build health check",
      description: "Implement live and ready endpoints for the API.",
      teamId: team.id,
      assignedTo: String(emp1._id),
      priority: "High",
      dueDate: "2026-12-20",
    }),
  });
  assert.equal(createRes.status, 201);
  const { task } = await createRes.json();

  // Outsider gets 404 on task read
  assert.equal((await call(`/api/tasks/${task.id}`, {
    headers: { Authorization: `Bearer ${outsider.token}` },
  })).status, 404);

  // Illegal transition Pending -> Completed returns 409
  const illegalRes = await call(`/api/tasks/${task.id}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${dev1.token}` },
    body: JSON.stringify({ status: "Completed" }),
  });
  assert.equal(illegalRes.status, 409);

  // Reassign Dev One -> Dev Two notifies both users
  const reassignRes = await call(`/api/tasks/${task.id}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${admin.token}` },
    body: JSON.stringify({ assignedTo: String(emp2._id) }),
  });
  assert.equal(reassignRes.status, 200);

  const dev1Notifs = await Notification.find({ userId: dev1.user._id }).sort({ createdAt: 1 });
  const dev2Notifs = await Notification.find({ userId: dev2.user._id }).sort({ createdAt: 1 });
  assert.deepEqual(dev1Notifs.map((n) => n.type), ["task_assigned", "task_unassigned"]);
  assert.deepEqual(dev2Notifs.map((n) => n.type), ["task_assigned"]);

  // Valid lifecycle: Pending -> In Progress -> Completed -> In Progress (reopen) -> Completed
  assert.equal((await call(`/api/tasks/${task.id}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${dev2.token}` },
    body: JSON.stringify({ status: "In Progress" }),
  })).status, 200);
  assert.equal((await call(`/api/tasks/${task.id}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${dev2.token}` },
    body: JSON.stringify({ status: "Completed" }),
  })).status, 200);
  assert.equal((await call(`/api/tasks/${task.id}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${admin.token}` },
    body: JSON.stringify({ status: "In Progress" }),
  })).status, 200);
  assert.equal((await call(`/api/tasks/${task.id}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${dev2.token}` },
    body: JSON.stringify({ status: "Completed" }),
  })).status, 200);

  const completionNotifs = await Notification.find({ userId: dev2.user._id, type: "task_completed" });
  const reopenNotifs = await Notification.find({ userId: dev2.user._id, type: "task_reopened" });
  assert.equal(completionNotifs.length, 2);
  assert.equal(reopenNotifs.length, 1);

  const activityLogs = await ActivityLog.find({ taskId: task.id });
  assert.ok(activityLogs.length >= 5);
});

test("bulk project plan save rolls back completely when one task fails validation", async () => {
  const admin = await createVerifiedUser({ name: "Admin", email: "admin@example.com", role: "admin" });
  const member = await createVerifiedUser({ name: "Member", email: "member@example.com" });
  const outsider = await createVerifiedUser({ name: "Outsider", email: "outsider@example.com" });

  const memberEmp = await Employee.create({
    name: "Member",
    email: "member@example.com",
    department: "Ops",
    designation: "Specialist",
    role: "Specialist",
    status: "active",
    userId: member.user._id,
  });
  const outsiderEmp = await Employee.create({
    name: "Outsider",
    email: "outsider@example.com",
    department: "Ops",
    designation: "Specialist",
    role: "Specialist",
    status: "active",
    userId: outsider.user._id,
  });

  const { team } = await (await call("/api/teams", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${admin.token}` },
    body: JSON.stringify({
      name: "Launch Team",
      members: [{ userId: String(member.user._id), role: "member" }],
    }),
  })).json();

  const { project } = await (await call("/api/projects", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${admin.token}` },
    body: JSON.stringify({ title: "Q4 Launch", teamId: team.id, targetDate: "2026-12-31" }),
  })).json();

  // Second task assigns an employee who is NOT in the team -> full rollback
  const failedBulk = await call(`/api/projects/${project.id}/tasks/bulk`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${admin.token}` },
    body: JSON.stringify({
      tasks: [
        {
          title: "Prepare launch checklist",
          description: "Write the complete launch readiness checklist.",
          assignedTo: String(memberEmp._id),
          priority: "High",
          dueDate: "2026-12-15",
          subtasks: [{ title: "Draft checklist", done: false }],
        },
        {
          title: "Invalid outsider task",
          description: "This task fails team membership check and triggers rollback.",
          assignedTo: String(outsiderEmp._id),
          priority: "Medium",
          dueDate: "2026-12-16",
          subtasks: [{ title: "Subtask", done: false }],
        },
      ],
    }),
  });
  assert.equal(failedBulk.status, 400);
  assert.equal(await Task.countDocuments({ projectId: project.id }), 0);
  assert.equal(await Notification.countDocuments({}), 0);
  assert.equal((await Project.findById(project.id)).status, "Planned");

  // Valid bulk save persists all tasks, subtasks, and moves project to Active
  const okBulk = await call(`/api/projects/${project.id}/tasks/bulk`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${admin.token}` },
    body: JSON.stringify({
      tasks: [
        {
          title: "Prepare launch checklist",
          description: "Write the complete launch readiness checklist.",
          assignedTo: String(memberEmp._id),
          priority: "High",
          dueDate: "2026-12-15",
          subtasks: [{ title: "Draft checklist", done: false }],
        },
      ],
    }),
  });
  assert.equal(okBulk.status, 201);
  assert.equal(await Task.countDocuments({ projectId: project.id }), 1);
  assert.equal((await Project.findById(project.id)).status, "Active");

  // Pagination & search filter on GET /api/tasks + health ready check
  const listRes = await call(`/api/tasks?scope=team&search=checklist&page=1&limit=10`, {
    headers: { Authorization: `Bearer ${admin.token}` },
  });
  assert.equal(listRes.status, 200);
  const listBody = await listRes.json();
  assert.equal(listBody.tasks.length, 1);
  assert.equal(listBody.tasks[0].subtasks.length, 1);
  expect(listBody.pagination).toEqual({ page: 1, limit: 10, total: 1, totalPages: 1 });

  const readyRes = await call("/api/health/ready");
  assert.equal(readyRes.status, 200);
});

test("refresh token rotation and reuse detection revoke the full family in MongoDB", async () => {
  const { user, cookies } = await createVerifiedUser({ name: "Rita", email: "rita@example.com" });
  const refreshCookie = cookies.find((c) => c.startsWith("pulsework_refresh=")).split(";")[0];
  const csrfCookie = cookies.find((c) => c.startsWith("pulsework_csrf=")).split(";")[0];
  const csrfValue = csrfCookie.slice("pulsework_csrf=".length);

  const rotateRes = await call("/api/auth/refresh", {
    method: "POST",
    headers: {
      Cookie: `${refreshCookie}; ${csrfCookie}`,
      "X-CSRF-Token": csrfValue,
    },
  });
  assert.equal(rotateRes.status, 200);
  const rotatedCookies = rotateRes.headers.getSetCookie();
  const nextRefreshCookie = rotatedCookies.find((c) => c.startsWith("pulsework_refresh=")).split(";")[0];
  const nextCsrfCookie = rotatedCookies.find((c) => c.startsWith("pulsework_csrf=")).split(";")[0];
  const nextCsrfValue = nextCsrfCookie.slice("pulsework_csrf=".length);

  // Replaying the initial refresh token triggers reuse detection and revokes the entire family
  const reuseRes = await call("/api/auth/refresh", {
    method: "POST",
    headers: {
      Cookie: `${refreshCookie}; ${nextCsrfCookie}`,
      "X-CSRF-Token": nextCsrfValue,
    },
  });
  assert.equal(reuseRes.status, 401);

  // Even the newly rotated token from that family is now revoked
  const afterReuseRes = await call("/api/auth/refresh", {
    method: "POST",
    headers: {
      Cookie: `${nextRefreshCookie}; ${nextCsrfCookie}`,
      "X-CSRF-Token": nextCsrfValue,
    },
  });
  assert.equal(afterReuseRes.status, 401);
  assert.equal(await RefreshToken.countDocuments({ userId: user._id, revokedAt: null }), 0);
});

test("scanDueTasks persists timezone-aware due-soon, overdue, and escalation notifications idempotently", async () => {
  const admin = await createVerifiedUser({ name: "Lead", email: "lead@example.com", role: "admin" });
  const emp = await Employee.create({
    name: "Lead",
    email: "lead@example.com",
    department: "Ops",
    designation: "Lead",
    role: "Lead",
    status: "active",
    userId: admin.user._id,
  });
  const team = await Team.create({
    name: "IST Team",
    timeZone: "Asia/Kolkata",
    createdBy: admin.user._id,
    members: [admin.user._id],
    memberRoles: [{ userId: admin.user._id, role: "owner" }],
  });
  await Task.create({
    title: "IST deadline task",
    description: "Check IST midnight boundary for due-soon and overdue.",
    teamId: team._id,
    assignedTo: emp._id,
    priority: "High",
    dueDate: new Date("2025-01-15T18:29:59.999Z"),
    dueTimezone: "Asia/Kolkata",
    createdBy: admin.user._id,
  });

  // 23:30 IST -> due soon, not overdue
  await scanDueTasks(new Date("2025-01-15T18:00:00.000Z"));
  await scanDueTasks(new Date("2025-01-15T18:00:00.000Z"));
  assert.equal(await Notification.countDocuments({ type: "deadline_approaching" }), 1);
  assert.equal(await Notification.countDocuments({ type: "task_overdue" }), 0);

  // 00:00:01 IST next day -> overdue + escalated
  await scanDueTasks(new Date("2025-01-15T18:30:01.000Z"));
  assert.equal(await Notification.countDocuments({ type: "task_overdue" }), 1);
  assert.equal(await Notification.countDocuments({ type: "overdue_escalation" }), 1);
});
