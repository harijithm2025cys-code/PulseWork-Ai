import mongoose from "mongoose";
import { Readable } from "node:stream";
import Employee from "../model/employee.js";
import Task from "../model/Task.js";
import Team from "../model/Team.js";
import User from "../model/User.js";
import ActivityLog from "../model/ActivityLog.js";
import Comment from "../model/Comment.js";
import Notification from "../model/Notification.js";
import { createNotification } from "../services/notifications.js";
import { deleteCloudinaryAsset, fetchCloudinaryAsset, uploadToCloudinary } from "../services/cloudinaryStorage.js";
import { logSecurityEvent } from "../services/securityLog.js";
import { dateAtEndOfDay, DEFAULT_TIME_ZONE, normalizeTimeZone } from "../services/dateTime.js";
import { withTransaction } from "../services/transactions.js";

const notFound = (res) => res.status(404).json({ message: "Task not found" });

const assignmentForbidden = (req, res) => {
  logSecurityEvent("forbidden", req, { resource: "task_assignment" });
  return res.status(403).json({ message: "Only admins can assign tasks to employees" });
};

async function getVisibleTeamIds(user) {
  const filter = user.role === "admin"
    ? { $or: [{ createdBy: user.id }, { members: user.id }] }
    : { members: user.id };
  return Team.distinct("_id", filter);
}

async function getManagedTeamIds(user) {
  return Team.distinct("_id", { createdBy: user.id });
}

async function getEmployeeForUser(userId, session) {
  return attachSession(Employee.findOne({ userId, status: "active" }), session, "_id");
}

async function getOrCreateTeam(userId, session) {
  return Team.findOneAndUpdate(
    { createdBy: userId },
    { $setOnInsert: { name: "My Team" }, $addToSet: { members: userId } },
    { upsert: true, new: true, setDefaultsOnInsert: true, session }
  );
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

// GET /api/tasks?scope=mine|created|assigned|team
export async function listTasks(req, res) {
  const scope = req.query.scope || (req.user.role === "admin" ? "team" : "mine");
  if (!["mine", "created", "assigned", "team"].includes(scope)) {
    return res.status(400).json({ message: "Choose a valid task scope" });
  }
  if (scope === "team" && req.user.role !== "admin") {
    logSecurityEvent("forbidden", req, { resource: "team_tasks" });
    return res.status(403).json({ message: "Forbidden" });
  }

  const teamIds = scope === "team"
    ? await getManagedTeamIds(req.user)
    : await getVisibleTeamIds(req.user);
  const filter = { teamId: { $in: teamIds } };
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

  const tasks = await populatedTaskQuery(Task.find(filter)).sort({ createdAt: -1 });
  res.json({ tasks });
}

export async function getTask(req, res) {
  if (!mongoose.isValidObjectId(req.params.id)) return notFound(res);
  const teamIds = await getVisibleTeamIds(req.user);
  const task = await Task.findOne({ _id: req.params.id, teamId: { $in: teamIds } });
  if (!task) return notFound(res);

  const employee = await getEmployeeForUser(req.user.id);
  const isAssignedEmployee = employee && String(task.assignedTo) === String(employee._id);
  const isCreator = String(task.createdBy) === req.user.id;
  if (!isCreator && req.user.role !== "admin" && !isAssignedEmployee) return notFound(res);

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
  if (!isCreator && req.user.role !== "admin" && !isAssignedEmployee) return notFound(res);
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
  if (hasAssignee && req.user.role !== "admin") return assignmentForbidden(req, res);

  const uploaded = req.file
    ? await uploadToCloudinary(req.file.buffer, { folder: "pulsework/tasks", resourceType: "image" })
    : null;

  try {
    let task;
    await withTransaction(async (session) => {
      const team = await getOrCreateTeam(req.user.id, session);
      const timeZone = normalizeTimeZone(team.timeZone || DEFAULT_TIME_ZONE);
      const employee = hasAssignee ? await getActiveAssignee(req.body.assignedTo, session) : null;
      if (hasAssignee && !employee) {
        throw Object.assign(
          new Error("Choose an active employee linked to an active account"),
          { status: 400 }
        );
      }
      if (employee?.userId) {
        await Team.updateOne(
          { _id: team._id },
          { $addToSet: { members: employee.userId } },
          { session }
        );
      }
      task = await Task.create({
        title: req.body.title,
        description: req.body.description,
        assignedTo: employee?._id ?? null,
        teamId: team._id,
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
      }, { session });
      await ActivityLog.create([{
        taskId: task._id,
        teamId: team._id,
        actorId: req.user.id,
        type: "task_created",
        changes: { title: task.title, status: task.status },
      }], { session });
      if (employee?.userId) {
        await createNotification({
          userId: employee.userId,
          taskId: task._id,
          type: "task_assigned",
          eventKey: `assignment:1:${employee.userId}`,
          message: `You were assigned "${task.title}".`,
          session,
        });
      }
      await task.populate({ path: "assignedTo", select: "name department designation role status" });
    });
    res.status(201).json({ task });
  } catch (error) {
    if (uploaded) {
      await deleteCloudinaryAsset(uploaded.public_id, uploaded.resource_type)
        .catch((cleanupError) => console.error("Could not remove unreferenced task image:", cleanupError.message));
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
  const isAdmin = req.user.role === "admin";
  if (!isCreator && !isAdmin && !isAssignedEmployee) return notFound(res);

  const updates = { ...req.body };
  if (Object.hasOwn(updates, "assignedTo") && !isAdmin) return assignmentForbidden(req, res);
  if (typeof updates.done === "boolean") {
    updates.status = updates.done ? "Completed" : "Pending";
    delete updates.done;
  }
  if (isAssignedEmployee && !isCreator && !isAdmin && Object.keys(updates).some((key) => key !== "status")) {
    logSecurityEvent("forbidden", req, { resource: "assigned_task_update" });
    return res.status(403).json({ message: "Assigned employees can only update task status" });
  }
  let updatedTask;
  let transactionNotFound = false;
  let transactionForbidden = false;
  const assignmentWasRequested = Object.hasOwn(updates, "assignedTo");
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
    if (!currentCreator && !isAdmin && !currentlyAssigned) {
      transactionNotFound = true;
      return;
    }
    if (
      currentlyAssigned &&
      !currentCreator &&
      !isAdmin &&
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
    if (assignmentChanged && nextAssigneeId) {
      const assignee = await getActiveAssignee(nextAssigneeId, session);
      if (!assignee) {
        throw Object.assign(
          new Error("Choose an active employee linked to an active account"),
          { status: 400 }
        );
      }
      updates.assignedTo = assignee._id;
    }
    const assignmentVersion = assignmentChanged ? (currentTask.assignmentVersion || 0) + 1 : currentTask.assignmentVersion || 0;
    const team = assignmentChanged || Object.hasOwn(updates, "dueDate")
      ? await attachSession(Team.findById(currentTask.teamId), session)
      : null;
    const timeZone = normalizeTimeZone(currentTask.dueTimezone || team?.timeZone || DEFAULT_TIME_ZONE);
    const changes = {};
    for (const field of ["title", "description", "priority", "status", "dueDate", "assignedTo"]) {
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
        await createNotification({
          userId: previousEmployee.userId,
          taskId: currentTask._id,
          type: "task_unassigned",
          eventKey: `unassignment:${assignmentVersion}:${previousEmployee.userId}`,
          message: `You are no longer assigned to "${currentTask.title}".`,
          session,
        });
        const remainingAssignment = await attachSession(Task.exists({
          _id: { $ne: currentTask._id },
          teamId: currentTask.teamId,
          assignedTo: previousAssigneeId,
        }), session);
        if (!remainingAssignment && String(team?.createdBy) !== String(previousEmployee.userId)) {
          await Team.updateOne(
            { _id: currentTask.teamId },
            { $pull: { members: previousEmployee.userId } },
            { session }
          );
        }
      }
      if (nextEmployee?.userId) {
        await Team.updateOne(
          { _id: currentTask.teamId },
          { $addToSet: { members: nextEmployee.userId } },
          { session }
        );
        await createNotification({
          userId: nextEmployee.userId,
          taskId: currentTask._id,
          type: "task_assigned",
          eventKey: `assignment:${assignmentVersion}:${nextEmployee.userId}`,
          message: `You were assigned "${updatedTask.title}".`,
          session,
        });
      }
    }

    if (updates.status === "Completed" && currentTask.status !== "Completed") {
      await createNotification({
        userId: currentTask.createdBy,
        taskId: currentTask._id,
        type: "task_completed",
        eventKey: `completion:${updatedTask.completedAt.getTime()}`,
        message: `Task "${updatedTask.title}" was completed.`,
        session,
      });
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
  if (transactionNotFound) return notFound(res);
  if (!updatedTask) return notFound(res);
  res.json({ task: updatedTask });
}

// DELETE /api/tasks/:id
export async function deleteTask(req, res) {
  if (!mongoose.isValidObjectId(req.params.id)) return notFound(res);
  const teamIds = await getVisibleTeamIds(req.user);
  const task = await Task.findOne({ _id: req.params.id, teamId: { $in: teamIds } });
  if (!task) return notFound(res);

  if (String(task.createdBy) !== req.user.id && req.user.role !== "admin") return notFound(res);
  let taskWasDeleted = false;
  await withTransaction(async (session) => {
    const deletedTask = await Task.findOneAndDelete({ _id: task._id, teamId: { $in: teamIds } }, { session });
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
  if (task.imagePublicId) {
    await deleteCloudinaryAsset(task.imagePublicId, task.imageResourceType || "image")
      .catch((error) => console.error("Could not remove deleted task image:", error.message));
  }
  res.json({ message: "Task deleted" });
}
