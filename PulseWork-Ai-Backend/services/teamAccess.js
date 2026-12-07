import mongoose from "mongoose";
import Team from "../model/Team.js";

export function getTeamRole(team, userId) {
  const member = team.memberRoles?.find((entry) => String(entry.userId) === String(userId));
  if (member) return member.role;
  if (String(team.createdBy) === String(userId)) return "owner";
  if (team.members?.some((id) => String(id) === String(userId))) return "member";
  return null;
}

export function isTeamMember(team, userId) {
  return getTeamRole(team, userId) !== null;
}

export function canManageTeam(team, userId, globalRole) {
  if (globalRole === "admin") return true;
  return ["owner", "manager"].includes(getTeamRole(team, userId));
}

export function teamMembershipFilter(userId) {
  return {
    $or: [
      { createdBy: userId },
      { members: userId },
      { "memberRoles.userId": userId },
    ],
  };
}

export async function listUserTeams(userId, globalRole) {
  if (globalRole === "admin") return Team.find().sort({ name: 1 });
  return Team.find(teamMembershipFilter(new mongoose.Types.ObjectId(userId))).sort({ name: 1 });
}

export async function getTeamForMember(teamId, userId, globalRole) {
  if (!mongoose.isValidObjectId(teamId)) return null;
  const team = await Team.findById(teamId);
  return team && (globalRole === "admin" || isTeamMember(team, userId)) ? team : null;
}

export async function getTeamIdsForUser(user, managedOnly = false) {
  if (user.role === "admin") return Team.distinct("_id", {});
  const membershipQuery = managedOnly
    ? {
      $or: [
        { createdBy: user.id },
        { memberRoles: { $elemMatch: { userId: user.id, role: { $in: ["owner", "manager"] } } } },
      ],
    }
    : teamMembershipFilter(user.id);
  return Team.distinct("_id", membershipQuery);
}
