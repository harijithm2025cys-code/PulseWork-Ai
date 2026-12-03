import mongoose from "mongoose";
import Employee from "../model/employee.js";
import Notification from "../model/Notification.js";
import Task from "../model/Task.js";
import { createNotification } from "../services/notifications.js";

async function syncDeadlineNotifications(userId) {
  const employee = await Employee.findOne({ userId, status: "active" }).select("_id");
  if (!employee) return;

  const cutoffDate = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
  const tasks = await Task.find({
    assignedTo: employee._id,
    status: { $ne: "Completed" },
    dueDate: { $lte: cutoffDate },
  }).select("_id title dueDate status").limit(200);
  const now = Date.now();
  for (const task of tasks) {
    const dueAt = new Date(`${task.dueDate}T23:59:59.999Z`).getTime();
    const hoursRemaining = (dueAt - now) / (60 * 60 * 1000);
    if (hoursRemaining < 0) {
      await createNotification({
        userId,
        taskId: task._id,
        type: "task_overdue",
        message: `Task "${task.title}" is overdue.`,
      });
    } else if (hoursRemaining <= 24) {
      await createNotification({
        userId,
        taskId: task._id,
        type: "deadline_approaching",
        message: `Task "${task.title}" is due within 24 hours.`,
      });
    }
  }
}

export async function listNotifications(req, res) {
  await syncDeadlineNotifications(req.user.id);
  const notifications = await Notification.find({ userId: req.user.id })
    .sort({ createdAt: -1 })
    .limit(50);
  res.json({ notifications });
}

export async function markNotificationRead(req, res) {
  if (!mongoose.isValidObjectId(req.params.id)) {
    return res.status(404).json({ message: "Notification not found" });
  }
  const notification = await Notification.findOneAndUpdate(
    { _id: req.params.id, userId: req.user.id },
    { $set: { readAt: new Date() } },
    { returnDocument: "after" }
  );
  if (!notification) return res.status(404).json({ message: "Notification not found" });
  res.json({ notification });
}
