import mongoose from "mongoose";
import ActivityLog from "../model/ActivityLog.js";
import Comment from "../model/Comment.js";
import Employee from "../model/employee.js";
import Task from "../model/Task.js";
import Team from "../model/Team.js";
import User from "../model/User.js";
import { canManageTeam, getTeamRole } from "../services/teamAccess.js";
import { createNotification } from "../services/notifications.js";
import { withTransaction } from "../services/transactions.js";
import { emitCommentEvent, emitNotificationEvent } from "../services/realtime.js";

const notFound = (res) => res.status(404).json({ message: "Task not found" });

async function getReadableTask(taskId, user) {
  if (!mongoose.isValidObjectId(taskId)) return null;
  const task = await Task.findById(taskId);
  if (!task) return null;
  const [team, employee] = await Promise.all([
    Team.findById(task.teamId),
    Employee.findOne({ userId: user.id, status: "active" }).select("_id"),
  ]);
  if (!team) return null;
  const canRead = String(task.createdBy) === user.id
    || canManageTeam(team, user.id, user.role)
    || (employee && String(task.assignedTo) === String(employee._id));
  return canRead ? { task, team } : null;
}

export async function listTaskComments(req, res) {
  const access = await getReadableTask(req.params.taskId, req.user);
  if (!access) return notFound(res);
  const comments = await Comment.find({ taskId: access.task._id })
    .populate({ path: "authorId", select: "name avatarUrl" })
    .sort({ createdAt: 1 })
    .limit(200);
  res.json({ comments });
}

export async function listTaskActivity(req, res) {
  const access = await getReadableTask(req.params.taskId, req.user);
  if (!access) return notFound(res);
  const activity = await ActivityLog.find({ taskId: access.task._id })
    .populate({ path: "actorId", select: "name avatarUrl" })
    .sort({ createdAt: -1 })
    .limit(100);
  res.json({ activity });
}

export async function createTaskComment(req, res) {
  const access = await getReadableTask(req.params.taskId, req.user);
  if (!access) return notFound(res);

  let comment;
  let task;
  const notificationEvents = [];
  let transactionNotFound = false;
  await withTransaction(async (session) => {
    task = await Task.findOne({ _id: access.task._id, teamId: access.team._id }).session(session);
    const team = await Team.findById(access.team._id).session(session);
    if (!task || !team) {
      transactionNotFound = true;
      return;
    }
    const authorEmployee = await Employee.findOne({ userId: req.user.id, status: "active" })
      .select("_id")
      .session(session);
    if (
      String(task.createdBy) !== req.user.id
      && !canManageTeam(team, req.user.id, req.user.role)
      && (!authorEmployee || String(task.assignedTo) !== String(authorEmployee._id))
    ) {
      transactionNotFound = true;
      return;
    }

    const recipients = new Set([String(task.createdBy)]);
    recipients.add(String(team.createdBy));
    for (const member of team.memberRoles || []) {
      if (member.role === "owner" || member.role === "manager") recipients.add(String(member.userId));
    }
    if (task.assignedTo) {
      const assignee = await Employee.findById(task.assignedTo).select("userId").session(session);
      if (assignee?.userId) recipients.add(String(assignee.userId));
    }
    const mentions = [...new Set(req.body.mentions || [])];
    if (mentions.some((userId) => !recipients.has(String(userId)))) {
      throw Object.assign(new Error("You can only mention people who can access this task"), { status: 400 });
    }
    const activeMentionedUsers = mentions.length
      ? await User.find({ _id: { $in: mentions }, isActive: { $ne: false } }).select("_id").session(session)
      : [];
    if (activeMentionedUsers.length !== mentions.length) {
      throw Object.assign(new Error("One or more mentioned users are unavailable"), { status: 400 });
    }

    [comment] = await Comment.create([{
      taskId: task._id,
      teamId: team._id,
      authorId: req.user.id,
      body: req.body.body,
      mentions,
    }], { session });
    await ActivityLog.create([{
      taskId: task._id,
      teamId: team._id,
      actorId: req.user.id,
      type: "comment_created",
      changes: { commentId: comment._id },
    }], { session });

    for (const userId of mentions) {
      if (String(userId) === req.user.id) continue;
      const eventKey = `comment:${comment._id}:${userId}`;
      const message = `${req.user.name || "A teammate"} mentioned you on "${task.title}".`;
      await createNotification({
        userId,
        taskId: task._id,
        type: "comment_mention",
        eventKey,
        message,
        session,
      });
      notificationEvents.push({
        userId,
        notification: {
          id: eventKey,
          userId: String(userId),
          taskId: String(task._id),
          type: "comment_mention",
          eventKey,
          message,
          readAt: null,
          createdAt: new Date().toISOString(),
        },
      });
    }
  });
  if (transactionNotFound || !comment) return notFound(res);
  await comment.populate({ path: "authorId", select: "name avatarUrl" });
  for (const { userId, notification } of notificationEvents) {
    emitNotificationEvent(userId, notification);
  }
  await emitCommentEvent(comment, task);
  res.status(201).json({ comment });
}
