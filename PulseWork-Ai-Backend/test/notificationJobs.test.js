import { test } from "@jest/globals";
import assert from "node:assert/strict";
import Employee from "../model/employee.js";
import Notification from "../model/Notification.js";
import Task from "../model/Task.js";
import Team from "../model/Team.js";
import User from "../model/User.js";
import { scanDueTasks, sendDailyDigests } from "../jobs/notificationJobs.js";
import { dateAtEndOfDay } from "../services/dateTime.js";

test("scanDueTasks classifies due-soon and overdue using timezone-aware dueDate and escalates high-priority tasks", async () => {
  const originalTaskFind = Task.find;
  const originalEmployeeFindById = Employee.findById;
  const originalTeamFindById = Team.findById;
  const originalNotificationUpdateOne = Notification.updateOne;

  const dueAt = dateAtEndOfDay("2025-01-15", "Asia/Kolkata"); // 2025-01-15T18:29:59.999Z
  const taskDoc = {
    _id: "64b000000000000000000050",
    title: "Submit compliance report",
    priority: "High",
    status: "Pending",
    dueDate: dueAt,
    createdBy: "64b000000000000000000001",
    assignedTo: "64b000000000000000000013",
    teamId: "64b000000000000000000008",
  };
  const notifications = [];
  Task.find = async (filter) => {
    if (filter.dueDate.$gt) {
      return dueAt > filter.dueDate.$gt && dueAt <= filter.dueDate.$lte ? [taskDoc] : [];
    }
    return dueAt <= filter.dueDate.$lte ? [taskDoc] : [];
  };
  Employee.findById = () => ({ select: async () => ({ userId: "64b000000000000000000002" }) });
  Team.findById = () => ({
    select: async () => ({
      createdBy: "64b000000000000000000004",
      memberRoles: [{ userId: "64b000000000000000000004", role: "owner" }],
    }),
  });
  Notification.updateOne = async (filter, update) => {
    notifications.push({ filter, update });
    return { acknowledged: true };
  };

  try {
    // 23:30 IST on 2025-01-15 -> still due soon, NOT overdue
    const beforeMidnight = await scanDueTasks(new Date("2025-01-15T18:00:00.000Z"));
    assert.deepEqual(beforeMidnight, { dueSoon: 1, overdue: 0 });
    assert.equal(notifications.every((n) => n.filter.type === "deadline_approaching"), true);

    notifications.length = 0;

    // 00:00:01 IST on 2025-01-16 -> overdue + manager escalation
    const afterMidnight = await scanDueTasks(new Date("2025-01-15T18:30:01.000Z"));
    assert.deepEqual(afterMidnight, { dueSoon: 0, overdue: 1 });
    assert.equal(notifications.some((n) => n.filter.type === "task_overdue"), true);
    assert.equal(notifications.some((n) => (
      n.filter.type === "overdue_escalation" && n.filter.userId === "64b000000000000000000004"
    )), true);
  } finally {
    Task.find = originalTaskFind;
    Employee.findById = originalEmployeeFindById;
    Team.findById = originalTeamFindById;
    Notification.updateOne = originalNotificationUpdateOne;
  }
});

test("sendDailyDigests keys digest notifications by each user's local calendar date", async () => {
  const originalEmployeeFind = Employee.find;
  const originalUserFindOne = User.findOne;
  const originalTaskFind = Task.find;
  const originalNotificationUpdateOne = Notification.updateOne;

  const created = [];
  Employee.find = () => ({
    select: async () => [{ _id: "64b000000000000000000013", userId: "64b000000000000000000001" }],
  });
  User.findOne = () => ({
    select: async () => ({ _id: "64b000000000000000000001", timeZone: "Asia/Kolkata" }),
  });
  Task.find = () => ({ select: async () => [{ _id: "64b000000000000000000050" }] });
  Notification.updateOne = async (filter) => {
    created.push(filter);
    return { acknowledged: true };
  };

  try {
    // 2025-01-15T20:00:00Z is 2025-01-16 01:30 in Asia/Kolkata
    await sendDailyDigests(new Date("2025-01-15T20:00:00.000Z"));
    assert.equal(created.length, 1);
    assert.equal(created[0].type, "daily_digest");
    assert.equal(created[0].eventKey, "daily-digest:2025-01-16");
  } finally {
    Employee.find = originalEmployeeFind;
    User.findOne = originalUserFindOne;
    Task.find = originalTaskFind;
    Notification.updateOne = originalNotificationUpdateOne;
  }
});
