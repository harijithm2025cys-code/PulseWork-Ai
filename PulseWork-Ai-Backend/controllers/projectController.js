import mongoose from "mongoose";
import Project from "../model/Project.js";
import Task from "../model/Task.js";
import Team from "../model/Team.js";
import Employee from "../model/employee.js";
import ActivityLog from "../model/ActivityLog.js";
import { createNotification } from "../services/notifications.js";
import { dateAtEndOfDay, DEFAULT_TIME_ZONE, normalizeTimeZone } from "../services/dateTime.js";
import { withTransaction } from "../services/transactions.js";
import { canManageTeam, isTeamMember } from "../services/teamAccess.js";
import { emitNotificationEvent, emitTaskEvent } from "../services/realtime.js";

const notFound = (res) => res.status(404).json({ message: "Project not found" });

function membershipQuery(teamId, user) {
  const filter = { _id: teamId };
  if (user.role !== "admin") {
    filter.$or = [
      { createdBy: user.id },
      { members: user.id },
      { "memberRoles.userId": user.id },
    ];
  }
  return Team.findOne(filter);
}

function publicNotification(userId, taskId, type, eventKey, message) {
  return {
    id: eventKey,
    userId: String(userId),
    taskId: String(taskId),
    type,
    eventKey,
    message,
    readAt: null,
    createdAt: new Date().toISOString(),
  };
}

export async function listProjects(req, res) {
  const teams = req.user.role === "admin"
    ? await Team.distinct("_id", {})
    : await Team.distinct("_id", {
      $or: [
        { createdBy: req.user.id },
        { members: req.user.id },
        { "memberRoles.userId": req.user.id },
      ],
    });
  const filter = { teamId: { $in: teams } };
  if (req.query.teamId) {
    if (!mongoose.isValidObjectId(req.query.teamId) || !teams.some((id) => String(id) === req.query.teamId)) {
      return res.status(404).json({ message: "Team not found" });
    }
    filter.teamId = req.query.teamId;
  }
  const projects = await Project.find(filter).sort({ updatedAt: -1 }).limit(100);
  res.json({ projects });
}

export async function getProject(req, res) {
  if (!mongoose.isValidObjectId(req.params.id)) return notFound(res);
  const project = await Project.findById(req.params.id);
  if (!project || !await membershipQuery(project.teamId, req.user)) return notFound(res);
  res.json({ project });
}

export async function createProject(req, res) {
  const team = await membershipQuery(req.body.teamId, req.user);
  if (!team) return res.status(404).json({ message: "Team not found" });
  const timeZone = normalizeTimeZone(team.timeZone || DEFAULT_TIME_ZONE);
  const project = await Project.create({
    title: req.body.title,
    teamId: team._id,
    targetDate: req.body.targetDate ? dateAtEndOfDay(req.body.targetDate, timeZone) : null,
    timeZone,
    createdBy: req.user.id,
    status: "Planned",
  });
  res.status(201).json({ project });
}

export async function saveProjectTasks(req, res) {
  if (!mongoose.isValidObjectId(req.params.id)) return notFound(res);
  const project = await Project.findById(req.params.id);
  if (!project || !await membershipQuery(project.teamId, req.user)) return notFound(res);

  const notificationEvents = [];
  let createdTasks = [];
  await withTransaction(async (session) => {
    const currentProject = await Project.findById(project._id).session(session);
    if (!currentProject) return;
    const team = await Team.findById(currentProject.teamId).session(session);
    if (!team || (req.user.role !== "admin" && !isTeamMember(team, req.user.id))) return;
    const canAssign = canManageTeam(team, req.user.id, req.user.role);
    const taskData = [];

    for (const task of req.body.tasks) {
      let employee = null;
      if (task.assignedTo) {
        if (!canAssign) {
          throw Object.assign(new Error("Only team owners and managers can assign tasks"), { status: 403 });
        }
        employee = await Employee.findOne({ _id: task.assignedTo, status: "active" })
          .select("userId")
          .session(session);
        if (!employee?.userId) {
          throw Object.assign(new Error("Choose an active employee linked to an active account"), { status: 400 });
        }
        if (!isTeamMember(team, employee.userId)) {
          throw Object.assign(new Error("Add the assignee to this team before assigning tasks"), { status: 400 });
        }
      }

      const subtasks = task.subtasks.map((item) => typeof item === "string"
        ? { title: item, done: false }
        : { title: item.title, done: item.done ?? false });
      taskData.push({
        title: task.title,
        description: task.description,
        assignedTo: employee?._id ?? null,
        teamId: team._id,
        projectId: currentProject._id,
        subtasks,
        priority: task.priority,
        dueDate: dateAtEndOfDay(task.dueDate, team.timeZone || DEFAULT_TIME_ZONE),
        dueTimezone: normalizeTimeZone(team.timeZone || DEFAULT_TIME_ZONE),
        status: "Pending",
        assignmentVersion: employee ? 1 : 0,
        createdBy: req.user.id,
      });
    }

    createdTasks = await Task.insertMany(taskData, { session, ordered: true });
    await ActivityLog.insertMany(createdTasks.map((task) => ({
      taskId: task._id,
      teamId: team._id,
      actorId: req.user.id,
      type: "task_created_from_plan",
      changes: { projectId: currentProject._id, title: task.title, status: task.status },
    })), { session });

    for (let index = 0; index < createdTasks.length; index += 1) {
      const task = createdTasks[index];
      const assignedTo = taskData[index].assignedTo;
      if (!assignedTo) continue;
      const employee = await Employee.findById(assignedTo).select("userId").session(session);
      if (!employee?.userId) continue;
      const eventKey = `assignment:1:${employee.userId}`;
      const message = `You were assigned "${task.title}".`;
      await createNotification({
        userId: employee.userId,
        taskId: task._id,
        type: "task_assigned",
        eventKey,
        message,
        session,
      });
      notificationEvents.push({
        userId: employee.userId,
        notification: publicNotification(employee.userId, task._id, "task_assigned", eventKey, message),
      });
    }

    currentProject.status = currentProject.status === "Planned" ? "Active" : currentProject.status;
    await currentProject.save({ session });
  });

  if (!createdTasks.length) return notFound(res);
  await Promise.all(createdTasks.map(async (task) => {
    await task.populate({ path: "assignedTo", select: "name department designation role status" });
    await emitTaskEvent("task:created", task);
  }));
  for (const { userId, notification } of notificationEvents) emitNotificationEvent(userId, notification);
  res.status(201).json({ project, tasks: createdTasks });
}

async function buildInsights(match) {
  const [summary = {}] = await Task.aggregate([
    { $match: match },
    {
      $group: {
        _id: null,
        total: { $sum: 1 },
        completed: { $sum: { $cond: [{ $eq: ["$status", "Completed"] }, 1, 0] } },
        overdue: {
          $sum: {
            $cond: [
              { $and: [{ $ne: ["$status", "Completed"] }, { $lt: ["$dueDate", new Date()] }] },
              1,
              0,
            ],
          },
        },
        onTimeCompleted: {
          $sum: {
            $cond: [
              { $and: [{ $eq: ["$status", "Completed"] }, { $lte: ["$completedAt", "$dueDate"] }] },
              1,
              0,
            ],
          },
        },
      },
    },
  ]);
  return {
    total: summary.total || 0,
    completed: summary.completed || 0,
    overdue: summary.overdue || 0,
    completionRate: summary.total ? Math.round((summary.completed / summary.total) * 100) : 0,
    onTimeRate: summary.completed ? Math.round((summary.onTimeCompleted / summary.completed) * 100) : 0,
  };
}

export async function getProjectInsights(req, res) {
  if (!mongoose.isValidObjectId(req.params.id)) return notFound(res);
  const project = await Project.findById(req.params.id);
  const team = project && await membershipQuery(project.teamId, req.user);
  if (!project || !team) return notFound(res);
  if (!canManageTeam(team, req.user.id, req.user.role)) {
    return res.status(403).json({ message: "Only a team owner or manager can view project insights" });
  }
  res.json({ insights: await buildInsights({ projectId: project._id }) });
}

export { buildInsights };
