import cron from "node-cron";
import Employee from "../model/employee.js";
import Task from "../model/Task.js";
import Team from "../model/Team.js";
import User from "../model/User.js";
import { dateKeyInTimeZone, DEFAULT_TIME_ZONE, normalizeTimeZone } from "../services/dateTime.js";
import { createNotification } from "../services/notifications.js";
import { logger } from "../services/logger.js";

const OPEN_STATUSES = ["Pending", "In Progress", "Review"];

function notificationRecipients(task, employee, team) {
  const recipients = new Set([String(task.createdBy)]);
  if (employee?.userId) recipients.add(String(employee.userId));
  if (team?.createdBy) recipients.add(String(team.createdBy));
  for (const member of team?.memberRoles || []) {
    if (member.role === "owner" || member.role === "manager") recipients.add(String(member.userId));
  }
  return [...recipients];
}

export async function scanDueTasks(now = new Date()) {
  const soonThrough = new Date(now.getTime() + 24 * 60 * 60 * 1000);
  const dueSoon = await Task.find({
    status: { $in: OPEN_STATUSES },
    dueDate: { $gt: now, $lte: soonThrough },
  });
  const overdue = await Task.find({
    status: { $in: OPEN_STATUSES },
    dueDate: { $lte: now },
  });
  const tasks = [...dueSoon.map((task) => ({ task, type: "deadline_approaching" })), ...overdue.map((task) => ({ task, type: "task_overdue" }))];

  for (const { task, type } of tasks) {
    const [employee, team] = await Promise.all([
      task.assignedTo ? Employee.findById(task.assignedTo).select("userId") : null,
      Team.findById(task.teamId).select("createdBy memberRoles"),
    ]);
    const eventKey = `${type}:${task.dueDate.toISOString()}`;
    const message = type === "deadline_approaching"
      ? `Task "${task.title}" is due within 24 hours.`
      : `Task "${task.title}" is overdue.`;
    await Promise.all(notificationRecipients(task, employee, team).map((userId) => createNotification({
      userId,
      taskId: task._id,
      type,
      eventKey,
      message,
    })));

    if (type === "task_overdue" && task.priority === "High" && team) {
      const managers = new Set([String(team.createdBy)]);
      for (const member of team.memberRoles || []) {
        if (member.role === "owner" || member.role === "manager") managers.add(String(member.userId));
      }
      const escalationKey = `overdue-escalation:${task.dueDate.toISOString()}`;
      await Promise.all([...managers].map((userId) => createNotification({
        userId,
        taskId: task._id,
        type: "overdue_escalation",
        eventKey: escalationKey,
        message: `High-priority task "${task.title}" is overdue.`,
      })));
    }
  }
  return { dueSoon: dueSoon.length, overdue: overdue.length };
}

export async function sendDailyDigests(now = new Date()) {
  const employees = await Employee.find({ status: "active", userId: { $ne: null } }).select("userId");
  const userIds = [...new Set(employees.map(({ userId }) => String(userId)))];
  for (const userId of userIds) {
    const user = await User.findOne({ _id: userId, isActive: { $ne: false } }).select("_id timeZone");
    if (!user) continue;
    const day = dateKeyInTimeZone(now, normalizeTimeZone(user.timeZone || DEFAULT_TIME_ZONE));
    const employeeIds = employees
      .filter((employee) => String(employee.userId) === userId)
      .map(({ _id }) => _id);
    const tasks = await Task.find({
      assignedTo: { $in: employeeIds },
      status: { $in: OPEN_STATUSES },
      dueDate: { $lte: new Date(now.getTime() + 24 * 60 * 60 * 1000) },
    }).select("_id");
    await createNotification({
      userId,
      type: "daily_digest",
      eventKey: `daily-digest:${day}`,
      message: `You have ${tasks.length} open task${tasks.length === 1 ? "" : "s"} due in the next 24 hours.`,
    });
  }
}

export function startNotificationJobs() {
  const dueScan = cron.schedule("*/5 * * * *", () => {
    scanDueTasks().catch((error) => logger.error({ err: error }, "Due-task notification scan failed"));
  });
  const digest = cron.schedule("0 9 * * *", () => {
    sendDailyDigests().catch((error) => logger.error({ err: error }, "Daily notification digest failed"));
  }, { timezone: "Asia/Kolkata" });
  return () => {
    dueScan.stop();
    digest.stop();
  };
}
