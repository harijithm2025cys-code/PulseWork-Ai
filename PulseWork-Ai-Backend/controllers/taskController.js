import mongoose from "mongoose";
import { Readable } from "node:stream";
import Employee from "../model/employee.js";
import Task from "../model/Task.js";
import Team from "../model/Team.js";
import Project from "../model/Project.js";
import User from "../model/User.js";
import ActivityLog from "../model/ActivityLog.js";
import Comment from "../model/Comment.js";
import Notification from "../model/Notification.js";
import { createNotification } from "../services/notifications.js";
import { deleteCloudinaryAsset, fetchCloudinaryAsset, uploadToCloudinary } from "../services/cloudinaryStorage.js";
import { logSecurityEvent } from "../services/securityLog.js";
import { dateAtEndOfDay, DEFAULT_TIME_ZONE, normalizeTimeZone } from "../services/dateTime.js";
import { withTransaction } from "../services/transactions.js";
import { canManageTeam, isTeamMember } from "../services/teamAccess.js";
import { emitNotificationEvent, emitTaskEvent } from "../services/realtime.js";
import { logger } from "../config/logger.js";

const notFound = (res) => res.status(404).json({ message: "Task not found" });

const assignmentForbidden = (req, res) => {
  logSecurityEvent("forbidden", req, { resource: "task_assignment" });
  return res.status(403).json({ message: "Only team owners and managers can assign tasks" });
};

async function getVisibleTeamIds(user) {
  if (user.role === "admin") return Team.distinct("_id", {});
  return Team.distinct("_id", {
    $or: [
      { createdBy: user.id },
      { members: user.id },
      { "memberRoles.userId": user.id },
    ],
  });
}

async function getManagedTeamIds(user) {
  if (user.role === "admin") return Team.distinct("_id", {});
  return Team.distinct("_id", {
    $or: [
      { createdBy: user.id },
      { memberRoles: { $elemMatch: { userId: user.id, role: { $in: ["owner", "manager"] } } } },
    ],
  });
}

async function getEmployeeForUser(userId, session) {
  return attachSession(Employee.findOne({ userId, status: "active" }), session, "_id");
}

async function getActiveAssignee(id, session) {
  const employee = await attachSession(Employee.findOne({ _id: id, status: "active" }), session);
  if (!employee?.userId) return null;

  const user = await attachSession(User.findById(employee.userId), session, "isActive");
  if (!user || user.isActive === false) return null;
  return employee;
}

function populatedTaskQuery(query) {
  return query.populate({
    path: "assignedTo",
    select: "name department designation role status",
  });
}

function attachSession(query, session, selection) {
  let current = query;
  if (selection && typeof current?.select === "function") current = current.select(selection);
  if (typeof current?.session === "function") current = current.session(session);
  return current;
}

async function createTransactionalNotification(events, data, session) {
  await createNotification({ ...data, session });
  events.push({
    userId: data.userId,
    notification: {
      id: data.eventKey,
      userId: String(data.userId),
      taskId: data.taskId ? String(data.taskId) : null,
      type: data.type,
      eventKey: data.eventKey,
      message: data.message,
      readAt: null,
      createdAt: new Date().toISOString(),
    },
  });
}

function publishNotificationEvents(events) {
  for (const { userId, notification } of events) emitNotificationEvent(userId, notification);
}

// GET /api/tasks?scope=mine|created|assigned|team
export async function listTasks(req, res) {
  const query = req.validatedQuery;
  const scope = query.scope || (req.user.role === "admin" ? "team" : "mine");
  if (!["mine", "created", "assigned", "team"].includes(scope)) {
    return res.status(400).json({ message: "Choose a valid task scope" });
  }
  const teamIds = scope === "team"
    ? await getManagedTeamIds(req.user)
    : await getVisibleTeamIds(req.user);
  if (scope === "team" && !teamIds.length) {
    logSecurityEvent("forbidden", req, { resource: "team_tasks" });
    return res.status(403).json({ message: "Forbidden" });
  }
  const visibleTeamIds = query.teamId
    ? teamIds.filter((teamId) => String(teamId) === query.teamId)
    : teamIds;
  const filter = { teamId: { $in: visibleTeamIds } };
  if (scope === "team") {
    // Admin team access is limited to teams managed by the authenticated admin.
  } else if (scope === "created") {
    filter.createdBy = req.user.id;
  } else if (scope === "assigned") {
    filter.createdBy = req.user.id;
    filter.assignedTo = { $ne: null };
  } else {
    const employee = await getEmployeeForUser(req.user.id);
    filter.$or = [
      { createdBy: req.user.id },
      ...(employee ? [{ assignedTo: employee._id }] : []),
    ];
  }
  if (query.status?.length) filter.status = { $in: query.status };
  if (query.priority) filter.priority = query.priority;
  if (query.assignedTo) filter.assignedTo = query.assignedTo;
  if (query.projectId) filter.projectId = query.projectId;
  if (query.search) {
    const escapedSearch = query.search.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    filter.$and = [{
      $or: [
        { title: { $regex: escapedSearch, $options: "i" } },
        { description: { $regex: escapedSearch, $options: "i" } },
      ],
    }];
  }

  const sortDirection = query.sortOrder === "asc" ? 1 : -1;
  const sort = { [query.sortBy]: sortDirection, _id: sortDirection };
  const skip = (query.page - 1) * query.limit;
  const [total, tasks] = await Promise.all([
    Task.countDocuments(filter),
    populatedTaskQuery(Task.find(filter))
      .sort(sort)
      .skip(skip)
      .limit(query.limit),
  ]);
  res.json({
    tasks,
    pagination: {
      page: query.page,
      limit: query.limit,
      total,
      totalPages: Math.ceil(total / query.limit),
    },
  });
}

export async function getTask(req, res) {
  if (!mongoose.isValidObjectId(req.params.id)) return notFound(res);
  const teamIds = await getVisibleTeamIds(req.user);
  const task = await Task.findOne({ _id: req.params.id, teamId: { $in: teamIds } });
  if (!task) return notFound(res);

  const employee = await getEmployeeForUser(req.user.id);
  const isAssignedEmployee = employee && String(task.assignedTo) === String(employee._id);
  const isCreator = String(task.createdBy) === req.user.id;
  const team = await Team.findById(task.teamId);
  const isManager = team && canManageTeam(team, req.user.id, req.user.role);
  if (!isCreator && !isManager && !isAssignedEmployee) return notFound(res);

  await task.populate({ path: "assignedTo", select: "name department designation role status" });
  res.json({ task });
}

export async function downloadTaskImage(req, res) {
  if (!mongoose.isValidObjectId(req.params.id)) return notFound(res);
  const teamIds = await getVisibleTeamIds(req.user);
  const task = await Task.findOne({ _id: req.params.id, teamId: { $in: teamIds } });
  if (!task) return notFound(res);

  const employee = await getEmployeeForUser(req.user.id);
  const isAssignedEmployee = employee && String(task.assignedTo) === String(employee._id);
  const isCreator = String(task.createdBy) === req.user.id;
  const team = await Team.findById(task.teamId);
  const isManager = team && canManageTeam(team, req.user.id, req.user.role);
  if (!isCreator && !isManager && !isAssignedEmployee) return notFound(res);
  if (!task.imageUrl) return res.status(404).json({ message: "Task image not found" });

  const upstream = await fetchCloudinaryAsset(task.imageUrl);
  if (!upstream.ok || !upstream.body) {
    return res.status(502).json({ message: "The task image is temporarily unavailable" });
  }
  const contentType = upstream.headers.get("content-type") || "application/octet-stream";
  if (!contentType.startsWith("image/")) {
    return res.status(502).json({ message: "The stored task attachment is not an image" });
  }
  res.setHeader("Content-Type", contentType);
  res.setHeader("Cache-Control", "private, no-store");
  res.setHeader("X-Content-Type-Options", "nosniff");
  return Readable.fromWeb(upstream.body).pipe(res);
}

// POST /api/tasks
export async function createTask(req, res) {
  const hasAssignee = req.body.assignedTo != null;
  let teamId = req.body.teamId;
  if (!teamId) {
    const userTeams = await Team.find({
      $or: [
        { createdBy: req.user.id },
        { members: req.user.id },
        { "memberRoles.userId": req.user.id },
      ],
    }).select("_id");
    if (userTeams.length !== 1) {
      return res.status(400).json({ message: "Choose a team for this task" });
    }
    [teamId] = userTeams.map(({ _id }) => String(_id));
  }

  const uploaded = req.file
    ? await uploadToCloudinary(req.file.buffer, { folder: "pulsework/tasks", resourceType: "image" })
    : null;

  try {
    let task;
    const notificationEvents = [];
    await withTransaction(async (session) => {
      const teamQuery = { _id: teamId };
      if (req.user.role !== "admin") {
        teamQuery.$or = [
          { createdBy: req.user.id },
          { members: req.user.id },
          { "memberRoles.userId": req.user.id },
        ];
      }
      const team = await attachSession(Team.findOne(teamQuery), session);
      if (!team) throw Object.assign(new Error("Team not found"), { status: 404 });
      const timeZone = normalizeTimeZone(team.timeZone || DEFAULT_TIME_ZONE);
      if (hasAssignee && !canManageTeam(team, req.user.id, req.user.role)) {
        throw Object.assign(new Error("Only team owners and managers can assign tasks"), { status: 403 });
      }
      const employee = hasAssignee ? await getActiveAssignee(req.body.assignedTo, session) : null;
      if (hasAssignee && !employee) {
        throw Object.assign(
          new Error("Choose an active employee linked to an active account"),
          { status: 400 }
        );
      }
      if (employee?.userId && !isTeamMember(team, employee.userId)) {
        throw Object.assign(new Error("Add the assignee to this team before assigning tasks"), { status: 400 });
      }
      if (req.body.projectId) {
        const project = await attachSession(
          Project.findOne({ _id: req.body.projectId, teamId: team._id }),
          session
        );
        if (!project) throw Object.assign(new Error("Project not found in this team"), { status: 404 });
      }
      [task] = await Task.create([{
        title: req.body.title,
        description: req.body.description,
        assignedTo: employee?._id ?? null,
        teamId: team._id,
        projectId: req.body.projectId || null,
        subtasks: req.body.subtasks || [],
        priority: req.body.priority,
        dueDate: dateAtEndOfDay(req.body.dueDate, timeZone),
        dueTimezone: timeZone,
        assignmentVersion: employee ? 1 : 0,
        status: "Pending",
        ...(uploaded && {
          imageUrl: uploaded.secure_url,
          imagePublicId: uploaded.public_id,
          imageResourceType: uploaded.resource_type,
        }),
        createdBy: req.user.id,
      }], { session });
      await ActivityLog.create([{
        taskId: task._id,
        teamId: team._id,
        actorId: req.user.id,
        type: "task_created",
        changes: { title: task.title, status: task.status },
      }], { session });
      if (employee?.userId) {
        await createTransactionalNotification(notificationEvents, {
          userId: employee.userId,
          taskId: task._id,
          type: "task_assigned",
          eventKey: `assignment:1:${employee.userId}`,
          message: `You were assigned "${task.title}".`,
        }, session);
      }
      await task.populate({ path: "assignedTo", select: "name department designation role status" });
    });
    publishNotificationEvents(notificationEvents);
    await emitTaskEvent("task:created", task);
    logger.info({ event: "task_created", taskId: String(task._id), teamId: String(task.teamId), userId: req.user.id }, "Task created");
    res.status(201).json({ task });
  } catch (error) {
    if (uploaded) {
      await deleteCloudinaryAsset(uploaded.public_id, uploaded.resource_type)
        .catch((cleanupError) => logger.error({ err: cleanupError, publicId: uploaded.public_id }, "Could not remove unreferenced task image"));
    }
    throw error;
  }
}

// PATCH /api/tasks/:id
export async function updateTask(req, res) {
  if (!mongoose.isValidObjectId(req.params.id)) return notFound(res);
  const teamIds = await getVisibleTeamIds(req.user);
  const task = await Task.findOne({ _id: req.params.id, teamId: { $in: teamIds } });
  if (!task) return notFound(res);

  const employee = await getEmployeeForUser(req.user.id);
  const isAssignedEmployee = employee && String(task.assignedTo) === String(employee._id);
  const isCreator = String(task.createdBy) === req.user.id;
  const taskTeam = await Team.findById(task.teamId);
  const isManager = taskTeam && canManageTeam(taskTeam, req.user.id, req.user.role);
  if (!isCreator && !isManager && !isAssignedEmployee) return notFound(res);

  const updates = { ...req.body };
  if (typeof updates.done === "boolean") {
    updates.status = updates.done ? "Completed" : "Pending";
    delete updates.done;
  }
  if (isAssignedEmployee && !isCreator && !isManager && Object.keys(updates).some((key) => key !== "status")) {
    logSecurityEvent("forbidden", req, { resource: "assigned_task_update" });
    return res.status(403).json({ message: "Assigned employees can only update task status" });
  }
  let updatedTask;
  const notificationEvents = [];
  let transactionNotFound = false;
  let transactionForbidden = false;
  let transactionConflict = false;
  const assignmentWasRequested = Object.hasOwn(updates, "assignedTo");
  if (assignmentWasRequested && !isManager) return assignmentForbidden(req, res);
  await withTransaction(async (session) => {
    const currentTask = await attachSession(
      Task.findOne({ _id: task._id, teamId: { $in: teamIds } }),
      session,
      "+assignmentVersion"
    );
    if (!currentTask) {
      transactionNotFound = true;
      return;
    }
    const activeEmployee = await getEmployeeForUser(req.user.id, session);
    const currentlyAssigned = activeEmployee && String(currentTask.assignedTo) === String(activeEmployee._id);
    const currentCreator = String(currentTask.createdBy) === req.user.id;
    const team = await attachSession(Team.findById(currentTask.teamId), session);
    const currentManager = team && canManageTeam(team, req.user.id, req.user.role);
    if (!currentCreator && !currentManager && !currentlyAssigned) {
      transactionNotFound = true;
      return;
    }
    if (
      currentlyAssigned &&
      !currentCreator &&
      !currentManager &&
      Object.keys(updates).some((key) => key !== "status")
    ) {
      transactionForbidden = true;
      return;
    }
    const previousAssigneeId = currentTask.assignedTo ? String(currentTask.assignedTo) : "";
    const nextAssigneeId = assignmentWasRequested && updates.assignedTo
      ? String(updates.assignedTo)
      : assignmentWasRequested
        ? ""
        : previousAssigneeId;
    const assignmentChanged = assignmentWasRequested && previousAssigneeId !== nextAssigneeId;
    const accessTeam = team;
    if (updates.status && updates.status !== currentTask.status) {
      const legalNext = {
        Pending: ["In Progress"],
        "In Progress": [team?.reviewEnabled ? "Review" : "Completed"],
        Review: ["Completed"],
        Completed: ["In Progress"],
      };
      if (!legalNext[currentTask.status]?.includes(updates.status)) {
        transactionConflict = true;
        return;
      }
    }
    if (assignmentChanged && nextAssigneeId) {
      const assignee = await getActiveAssignee(nextAssigneeId, session);
      if (!assignee) {
        throw Object.assign(
          new Error("Choose an active employee linked to an active account"),
          { status: 400 }
        );
      }
      updates.assignedTo = assignee._id;
      if (!isTeamMember(accessTeam, assignee.userId)) {
        throw Object.assign(new Error("Add the assignee to this team before assigning tasks"), { status: 400 });
      }
    }
    const assignmentVersion = assignmentChanged ? (currentTask.assignmentVersion || 0) + 1 : currentTask.assignmentVersion || 0;
    if (assignmentWasRequested && !canManageTeam(accessTeam, req.user.id, req.user.role)) {
      transactionForbidden = true;
      return;
    }
    const timeZone = normalizeTimeZone(currentTask.dueTimezone || team?.timeZone || DEFAULT_TIME_ZONE);
    const changes = {};
    for (const field of ["title", "description", "priority", "status", "dueDate", "assignedTo", "subtasks"]) {
      if (Object.hasOwn(updates, field)) changes[field] = { from: currentTask[field] ?? null, to: updates[field] ?? null };
    }

    if (Object.hasOwn(updates, "dueDate")) {
      updates.dueDate = dateAtEndOfDay(updates.dueDate, timeZone);
      updates.dueTimezone = timeZone;
    }
    if (updates.status === "In Progress" && currentTask.status !== "In Progress") updates.startedAt = new Date();
    if (updates.status === "Completed" && currentTask.status !== "Completed") updates.completedAt = new Date();
    if (updates.status && updates.status !== "Completed" && currentTask.status === "Completed") updates.completedAt = null;
    if (assignmentChanged) updates.assignmentVersion = assignmentVersion;

    updatedTask = await Task.findOneAndUpdate(
      { _id: currentTask._id, teamId: { $in: teamIds } },
      { $set: updates },
      { returnDocument: "after", runValidators: true, session }
    );
    if (!updatedTask) return;

    if (assignmentChanged) {
      const previousEmployee = previousAssigneeId
        ? await attachSession(Employee.findById(previousAssigneeId), session, "userId")
        : null;
      const nextEmployee = nextAssigneeId
        ? await attachSession(Employee.findById(nextAssigneeId), session, "userId")
        : null;
      if (previousEmployee?.userId) {
        await createTransactionalNotification(notificationEvents, {
          userId: previousEmployee.userId,
          taskId: currentTask._id,
          type: "task_unassigned",
          eventKey: `unassignment:${assignmentVersion}:${previousEmployee.userId}`,
          message: `You are no longer assigned to "${currentTask.title}".`,
        }, session);
      }
      if (nextEmployee?.userId) {
        await createTransactionalNotification(notificationEvents, {
          userId: nextEmployee.userId,
          taskId: currentTask._id,
          type: "task_assigned",
          eventKey: `assignment:${assignmentVersion}:${nextEmployee.userId}`,
          message: `You were assigned "${updatedTask.title}".`,
        }, session);
      }
    }

    if (updates.status === "Completed" && currentTask.status !== "Completed") {
      const recipients = new Set([String(currentTask.createdBy)]);
      if (nextAssigneeId) {
        const assignee = await attachSession(Employee.findById(nextAssigneeId), session, "userId");
        if (assignee?.userId) recipients.add(String(assignee.userId));
      }
      for (const member of accessTeam.memberRoles || []) {
        if (member.role === "owner" || member.role === "manager") recipients.add(String(member.userId));
      }
      await Promise.all([...recipients].map((userId) => createTransactionalNotification(notificationEvents, {
        userId,
        taskId: currentTask._id,
        type: "task_completed",
        eventKey: `completion:${updatedTask.completedAt.getTime()}`,
        message: `Task "${updatedTask.title}" was completed.`,
      }, session)));
    }
    if (
      updates.status &&
      updates.status !== currentTask.status &&
      updates.status !== "Completed" &&
      !(currentTask.status === "Completed" && updates.status === "In Progress")
    ) {
      const recipients = new Set([String(currentTask.createdBy)]);
      if (nextAssigneeId) {
        const assignee = await attachSession(Employee.findById(nextAssigneeId), session, "userId");
        if (assignee?.userId) recipients.add(String(assignee.userId));
      }
      const notificationType = updates.status === "Review" ? "task_review_requested" : "task_started";
      const eventKey = `status:${updates.status}:${updatedTask.updatedAt?.getTime() || Date.now()}`;
      await Promise.all([...recipients].map((userId) => createTransactionalNotification(notificationEvents, {
        userId,
        taskId: currentTask._id,
        type: notificationType,
        eventKey,
        message: `Task "${updatedTask.title}" moved to ${updates.status}.`,
      }, session)));
    }
    if (currentTask.status === "Completed" && updates.status === "In Progress" && nextAssigneeId) {
      const assignee = await attachSession(Employee.findById(nextAssigneeId), session, "userId");
      if (assignee?.userId) {
        await createTransactionalNotification(notificationEvents, {
          userId: assignee.userId,
          taskId: currentTask._id,
          type: "task_reopened",
          eventKey: `reopened:${updatedTask.updatedAt?.getTime() || Date.now()}`,
          message: `Task "${updatedTask.title}" was reopened.`,
        }, session);
      }
    }
    if (Object.keys(changes).length) {
      await ActivityLog.create([{
        taskId: currentTask._id,
        teamId: currentTask.teamId,
        actorId: req.user.id,
        type: "task_updated",
        changes,
      }], { session });
    }
    await updatedTask.populate({ path: "assignedTo", select: "name department designation role status" });
  });
  if (transactionForbidden) {
    logSecurityEvent("forbidden", req, { resource: "assigned_task_update" });
    return res.status(403).json({ message: "Assigned employees can only update task status" });
  }
  if (transactionConflict) {
    return res.status(409).json({ message: "That task status transition is not allowed" });
  }
  if (transactionNotFound) return notFound(res);
  if (!updatedTask) return notFound(res);
  publishNotificationEvents(notificationEvents);
  await emitTaskEvent("task:updated", updatedTask);
  logger.info({ event: "task_updated", taskId: String(updatedTask._id), teamId: String(updatedTask.teamId), userId: req.user.id }, "Task updated");
  res.json({ task: updatedTask });
}

// DELETE /api/tasks/:id
export async function deleteTask(req, res) {
  if (!mongoose.isValidObjectId(req.params.id)) return notFound(res);
  const teamIds = await getVisibleTeamIds(req.user);
  const task = await Task.findOne({ _id: req.params.id, teamId: { $in: teamIds } });
  if (!task) return notFound(res);

  const team = await Team.findById(task.teamId);
  if (String(task.createdBy) !== req.user.id && !canManageTeam(team, req.user.id, req.user.role)) return notFound(res);
  let taskWasDeleted = false;
  let deletedTask;
  await withTransaction(async (session) => {
    deletedTask = await Task.findOneAndDelete({ _id: task._id, teamId: { $in: teamIds } }, { session });
    if (!deletedTask) return;
    taskWasDeleted = true;
    await Promise.all([
      Notification.deleteMany({ taskId: task._id }, { session }),
      Comment.deleteMany({ taskId: task._id }, { session }),
      ActivityLog.create([{
        taskId: task._id,
        teamId: task.teamId,
        actorId: req.user.id,
        type: "task_deleted",
        changes: { title: task.title },
      }], { session }),
    ]);
  });
  if (!taskWasDeleted) return notFound(res);
  await emitTaskEvent("task:deleted", deletedTask);
  if (task.imagePublicId) {
    await deleteCloudinaryAsset(task.imagePublicId, task.imageResourceType || "image")
      .catch((error) => logger.error({ err: error, publicId: task.imagePublicId }, "Could not remove deleted task image"));
  }
  logger.info({ event: "task_deleted", taskId: String(task._id), teamId: String(task.teamId), userId: req.user.id }, "Task deleted");
  res.json({ message: "Task deleted" });
}
