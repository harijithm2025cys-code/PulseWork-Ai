import mongoose from "mongoose";
import Employee from "../model/employee.js";
import Team from "../model/Team.js";
import User from "../model/User.js";
import Task from "../model/Task.js";
import TeamInvitation from "../model/TeamInvitation.js";
import { canManageTeam, getTeamForMember, listUserTeams } from "../services/teamAccess.js";
import { buildInsights } from "./projectController.js";
import { AIProviderError, generateAIText } from "../services/aiProvider.js";
import { buildAppUrl, isEmailDeliveryConfigured, sendEmail } from "../services/emailDelivery.js";
import { hashOneTimeToken } from "../services/oneTimeAuthTokens.js";
import { randomBytes } from "node:crypto";
import { logger } from "../config/logger.js";

const notFound = (res) => res.status(404).json({ message: "Team not found" });
const forbidden = (res) => res.status(403).json({ message: "Only a team owner or manager can manage this team" });

export async function listTeams(req, res) {
  const teams = await listUserTeams(req.user.id, req.user.role);
  res.json({ teams });
}

export async function getTeam(req, res) {
  const team = await getTeamForMember(req.params.id, req.user.id, req.user.role);
  if (!team) return notFound(res);
  res.json({ team });
}

export async function getTeamInsights(req, res) {
  const team = await getTeamForMember(req.params.id, req.user.id, req.user.role);
  if (!team) return notFound(res);
  if (!canManageTeam(team, req.user.id, req.user.role)) return forbidden(res);
  const memberUserIds = new Set([
    String(team.createdBy),
    ...(team.members || []).map(String),
    ...(team.memberRoles || []).map(({ userId }) => String(userId)),
  ]);
  const employees = await Employee.find({
    userId: { $in: [...memberUserIds] },
    status: "active",
  }).select("name userId department designation");
  const [taskCounts, insights] = await Promise.all([
    Task.aggregate([
      { $match: { teamId: team._id, assignedTo: { $in: employees.map(({ _id }) => _id) } } },
      {
        $group: {
          _id: "$assignedTo",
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
        },
      },
    ]),
    buildInsights({ teamId: team._id }),
  ]);
  const countsByEmployee = new Map(taskCounts.map((entry) => [String(entry._id), entry]));
  const workload = employees.map((employee) => {
    const counts = countsByEmployee.get(String(employee._id));
    return {
      employee: {
        id: String(employee._id),
        name: employee.name,
        department: employee.department,
        designation: employee.designation,
      },
      total: counts?.total || 0,
      completed: counts?.completed || 0,
      overdue: counts?.overdue || 0,
    };
  }).sort((a, b) => b.overdue - a.overdue || b.total - a.total || a.employee.name.localeCompare(b.employee.name));
  res.json({ insights, workload });
}

export async function suggestTeamAssignees(req, res) {
  const team = await getTeamForMember(req.body.teamId, req.user.id, req.user.role);
  if (!team) return res.status(404).json({ message: "Team not found" });
  if (!canManageTeam(team, req.user.id, req.user.role)) return forbidden(res);

  const teamUserIds = new Set([
    String(team.createdBy),
    ...(team.members || []).map(String),
    ...(team.memberRoles || []).map(({ userId }) => String(userId)),
  ]);
  const employees = await Employee.find({
    userId: { $in: [...teamUserIds] },
    status: "active",
  }).select("name userId");
  const users = await User.find({
    _id: { $in: employees.map(({ userId }) => userId) },
    isActive: { $ne: false },
  }).select("_id");
  const activeUsers = new Set(users.map(({ _id }) => String(_id)));
  const activeEmployees = employees.filter(({ userId }) => activeUsers.has(String(userId)));
  const workload = await Task.aggregate([
    { $match: { teamId: team._id, status: { $in: ["Pending", "In Progress", "Review"] } } },
    {
      $group: {
        _id: "$assignedTo",
        openTasks: { $sum: 1 },
        overdueTasks: { $sum: { $cond: [{ $lt: ["$dueDate", new Date()] }, 1, 0] } },
      },
    },
  ]);
  const byEmployee = new Map(workload.map((entry) => [String(entry._id), entry]));
  const ranking = activeEmployees.map((employee) => ({
    employeeId: String(employee._id),
    userId: String(employee.userId),
    name: employee.name,
    openTasks: byEmployee.get(String(employee._id))?.openTasks || 0,
    overdueTasks: byEmployee.get(String(employee._id))?.overdueTasks || 0,
  })).sort((a, b) => a.openTasks - b.openTasks
    || a.overdueTasks - b.overdueTasks
    || a.name.localeCompare(b.name));
  if (!ranking.length) return res.json({ suggestions: [] });

  const startedAt = Date.now();
  try {
    const prompt = JSON.stringify({
      title: req.body.title || null,
      rankedMembers: ranking.map(({ openTasks, overdueTasks }, index) => ({
        rank: index + 1,
        openTasks,
        overdueTasks,
      })),
    });
    const text = await generateAIText({
      prompt,
      systemInstruction: "Explain each member's already-computed workload rank in one concise sentence. Never reorder members, recommend a different rank, or make an assignment. Return only JSON shaped as {explanations:[{rank:number,text:string}]}. The rank values must match the input.",
      generationConfig: { temperature: 0.1, maxOutputTokens: 1200, responseMimeType: "application/json" },
    });
    const parsed = JSON.parse(text);
    if (!Array.isArray(parsed.explanations)
      || parsed.explanations.length !== ranking.length
      || parsed.explanations.some((item, index) => item.rank !== index + 1 || typeof item.text !== "string")) {
      return res.status(502).json({ message: "AI returned an invalid workload explanation. Please try again." });
    }
    logger.info({ event: "ai_request", type: "assignee-suggestions", durationMs: Date.now() - startedAt, userId: req.user.id }, "AI request completed");
    res.json({
      suggestions: ranking.map((suggestion, index) => ({
        ...suggestion,
        explanation: parsed.explanations[index].text,
      })),
    });
  } catch (error) {
    if (error instanceof AIProviderError) {
      return res.status(error.status).json({ message: error.message });
    }
    if (error instanceof SyntaxError) {
      return res.status(502).json({ message: "AI returned an invalid workload explanation. Please try again." });
    }
    throw error;
  }
}

export async function createTeam(req, res) {
  const ownerId = new mongoose.Types.ObjectId(req.user.id);
  const requestedMembers = req.body.members || [];
  const uniqueMembers = [...new Map(requestedMembers.map((member) => [member.userId, member])).values()];
  const userIds = uniqueMembers.map(({ userId }) => userId).filter((id) => id !== req.user.id);
  const users = userIds.length
    ? await User.find({ _id: { $in: userIds }, isActive: { $ne: false } }).select("_id")
    : [];
  if (users.length !== userIds.length) return res.status(400).json({ message: "Every team member must be an active user" });

  const roles = [
    { userId: ownerId, role: "owner" },
    ...uniqueMembers
      .filter(({ userId }) => userId !== req.user.id)
      .map(({ userId, role }) => ({ userId, role })),
  ];
  const team = await Team.create({
    name: req.body.name,
    createdBy: ownerId,
    timeZone: req.body.timeZone,
    reviewEnabled: req.body.reviewEnabled,
    members: [ownerId, ...users.map(({ _id }) => _id)],
    memberRoles: roles,
  });
  res.status(201).json({ team });
}

export async function updateTeam(req, res) {
  if (!mongoose.isValidObjectId(req.params.id)) return notFound(res);
  const team = await Team.findById(req.params.id);
  if (!team) return notFound(res);
  if (!canManageTeam(team, req.user.id, req.user.role)) return forbidden(res);
  Object.assign(team, req.body);
  await team.save();
  res.json({ team });
}

export async function addTeamMember(req, res) {
  if (!mongoose.isValidObjectId(req.params.id)) return notFound(res);
  const team = await Team.findById(req.params.id);
  if (!team) return notFound(res);
  if (req.user.role !== "admin" || !canManageTeam(team, req.user.id, req.user.role)) return forbidden(res);
  const memberId = new mongoose.Types.ObjectId(req.body.userId);
  const user = await User.findOne({ _id: memberId, isActive: { $ne: false } }).select("_id");
  if (!user) return res.status(404).json({ message: "Active user not found" });

  team.memberRoles ||= [];
  const existing = team.memberRoles.find((member) => String(member.userId) === String(memberId));
  if (existing) existing.role = req.body.role;
  else team.memberRoles.push({ userId: memberId, role: req.body.role });
  if (!team.members.some((id) => String(id) === String(memberId))) team.members.push(memberId);
  await team.save();
  res.json({ team });
}

export async function inviteTeamMember(req, res) {
  if (!mongoose.isValidObjectId(req.params.id)) return notFound(res);
  const team = await getTeamForMember(req.params.id, req.user.id, req.user.role);
  if (!team) return notFound(res);
  if (!canManageTeam(team, req.user.id, req.user.role)) return forbidden(res);
  if (!isEmailDeliveryConfigured()) {
    return res.status(503).json({ message: "Email delivery is not configured" });
  }

  const existingUser = await User.findOne({ email: req.body.email }).select("_id");
  if (existingUser && (
    team.members.some((id) => String(id) === String(existingUser._id))
    || team.memberRoles?.some((member) => String(member.userId) === String(existingUser._id))
  )) {
    return res.status(409).json({ message: "This user is already a team member" });
  }
  const pending = await TeamInvitation.exists({
    teamId: team._id,
    email: req.body.email,
    acceptedAt: null,
    expiresAt: { $gt: new Date() },
  });
  if (pending) return res.status(409).json({ message: "An active invitation already exists for this email" });

  const token = randomBytes(32).toString("base64url");
  const invitation = await TeamInvitation.create({
    teamId: team._id,
    email: req.body.email,
    role: req.body.role,
    invitedBy: req.user.id,
    tokenHash: hashOneTimeToken(token),
    expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
  });
  try {
    await sendEmail({
      to: req.body.email,
      subject: `Invitation to join ${team.name} on PulseWork`,
      text: `Accept your team invitation: ${buildAppUrl(`/accept-invite?token=${token}`)}`,
    });
  } catch (error) {
    await TeamInvitation.deleteOne({ _id: invitation._id });
    throw error;
  }
  res.status(201).json({ message: "Team invitation sent" });
}

export async function removeTeamMember(req, res) {
  if (!mongoose.isValidObjectId(req.params.id) || !mongoose.isValidObjectId(req.params.userId)) return notFound(res);
  const team = await Team.findById(req.params.id);
  if (!team) return notFound(res);
  if (req.user.role !== "admin" || !canManageTeam(team, req.user.id, req.user.role)) return forbidden(res);
  if (String(team.createdBy) === req.params.userId) {
    return res.status(409).json({ message: "Transfer team ownership before removing its owner" });
  }
  const employee = await Employee.findOne({ userId: req.params.userId }).select("_id");
  if (employee && await Task.exists({ teamId: team._id, assignedTo: employee._id })) {
    return res.status(409).json({ message: "Reassign this member's tasks before removing them from the team" });
  }
  team.members = team.members.filter((id) => String(id) !== req.params.userId);
  team.memberRoles = (team.memberRoles || []).filter((member) => String(member.userId) !== req.params.userId);
  await team.save();
  res.json({ team });
}
