import mongoose from "mongoose";
import { Readable } from "node:stream";
import Employee from "../model/employee.js";
import Task from "../model/Task.js";
import Team from "../model/Team.js";
import User from "../model/User.js";
import { createNotification } from "../services/notifications.js";
import { deleteCloudinaryAsset, fetchCloudinaryAsset, uploadToCloudinary } from "../services/cloudinaryStorage.js";
import { logSecurityEvent } from "../services/securityLog.js";

const notFound = (res) => res.status(404).json({ message: "Task not found" });

async function getVisibleTeamIds(user) {
  const filter = user.role === "admin"
    ? { $or: [{ createdBy: user.id }, { members: user.id }] }
    : { members: user.id };
  return Team.distinct("_id", filter);
}

async function getManagedTeamIds(user) {
  return Team.distinct("_id", { createdBy: user.id });
}

async function getEmployeeForUser(userId) {
  return Employee.findOne({ userId, status: "active" }).select("_id");
}

async function getOrCreateTeam(userId) {
  return Team.findOneAndUpdate(
    { createdBy: userId },
    { $setOnInsert: { name: "My Team" }, $addToSet: { members: userId } },
    { upsert: true, new: true, setDefaultsOnInsert: true }
  );
}

async function getActiveAssignee(id) {
  const employee = await Employee.findOne({ _id: id, status: "active" });
  if (!employee?.userId) return null;

  const user = await User.findById(employee.userId).select("isActive");
  if (!user || user.isActive === false) return null;
  return employee;
}

function populatedTaskQuery(query) {
  return query.populate({
    path: "assignedTo",
    select: "name department designation role status",
  });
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
  const employee = await getActiveAssignee(req.body.assignedTo);
  if (!employee) return res.status(400).json({ message: "Choose an active employee linked to an active account" });

  const team = await getOrCreateTeam(req.user.id);
  if (employee.userId) {
    await Team.updateOne({ _id: team._id }, { $addToSet: { members: employee.userId } });
  }

  const uploaded = req.file
    ? await uploadToCloudinary(req.file.buffer, { folder: "pulsework/tasks", resourceType: "image" })
    : null;

  try {
    const task = await Task.create({
      title: req.body.title,
      description: req.body.description,
      assignedTo: employee._id,
      teamId: team._id,
      priority: req.body.priority,
      dueDate: req.body.dueDate,
      status: "Pending",
      ...(uploaded && {
        imageUrl: uploaded.secure_url,
        imagePublicId: uploaded.public_id,
        imageResourceType: uploaded.resource_type,
      }),
      createdBy: req.user.id,
    });
    await task.populate({ path: "assignedTo", select: "name department designation role status" });
    await createNotification({
      userId: employee.userId,
      taskId: task._id,
      type: "task_assigned",
      message: `You were assigned "${task.title}".`,
    }).catch((error) => console.error("Could not create task assignment notification:", error.message));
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
  if (typeof updates.done === "boolean") {
    updates.status = updates.done ? "Completed" : "Pending";
    delete updates.done;
  }
  if (isAssignedEmployee && !isCreator && !isAdmin && Object.keys(updates).some((key) => key !== "status")) {
    logSecurityEvent("forbidden", req, { resource: "assigned_task_update" });
    return res.status(403).json({ message: "Assigned employees can only update task status" });
  }
  if (updates.assignedTo) {
    const assignee = await getActiveAssignee(updates.assignedTo);
    if (!assignee) return res.status(400).json({ message: "Choose an active employee linked to an active account" });
    updates.assignedTo = assignee._id;
  }

  const updatedTask = await Task.findOneAndUpdate(
    { _id: task._id, teamId: { $in: teamIds } },
    updates,
    { returnDocument: "after", runValidators: true }
  );
  if (!updatedTask) return notFound(res);
  if (updates.status === "Completed" && task.status !== "Completed" && String(task.createdBy) !== req.user.id) {
    await createNotification({
      userId: task.createdBy,
      taskId: task._id,
      type: "task_completed",
      message: `Task "${task.title}" was completed.`,
    }).catch((error) => console.error("Could not create task completion notification:", error.message));
  }
  if (updates.assignedTo) {
    const assignedEmployee = await Employee.findById(updates.assignedTo).select("userId");
    if (assignedEmployee?.userId) {
      await Team.updateOne({ _id: task.teamId }, { $addToSet: { members: assignedEmployee.userId } });
    }
  }
  await updatedTask.populate({ path: "assignedTo", select: "name department designation role status" });
  res.json({ task: updatedTask });
}

// DELETE /api/tasks/:id
export async function deleteTask(req, res) {
  if (!mongoose.isValidObjectId(req.params.id)) return notFound(res);
  const teamIds = await getVisibleTeamIds(req.user);
  const task = await Task.findOne({ _id: req.params.id, teamId: { $in: teamIds } });
  if (!task) return notFound(res);

  if (String(task.createdBy) !== req.user.id && req.user.role !== "admin") return notFound(res);
  if (task.imagePublicId) {
    await deleteCloudinaryAsset(task.imagePublicId, task.imageResourceType || "image");
  }
  await task.deleteOne();
  res.json({ message: "Task deleted" });
}
