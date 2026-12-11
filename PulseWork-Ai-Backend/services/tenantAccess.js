import Team from "../model/Team.js";

export const personalTenantId = (userId) => `user:${String(userId)}`;

export async function getAuthorizedTenantIds(userId) {
  const tenants = [personalTenantId(userId)];
  const teams = await Team.find({
    $or: [
      { createdBy: userId },
      { members: userId },
      { "memberRoles.userId": userId },
    ],
  }).select("_id");

  for (const team of teams) {
    tenants.push(String(team._id || team.id));
  }
  return [...new Set(tenants)];
}

export async function resolveUploadTenant(userId, requestedTeamId) {
  if (!requestedTeamId) {
    return { tenantId: personalTenantId(userId), teamId: null };
  }
  const team = await Team.findById(requestedTeamId).select("_id createdBy members memberRoles");
  if (!team) {
    throw Object.assign(new Error("Team not found"), { status: 404 });
  }
  const uid = String(userId);
  const isMember = String(team.createdBy) === uid
    || (team.members || []).some((member) => String(member) === uid)
    || (team.memberRoles || []).some((entry) => String(entry.userId) === uid);
  if (!isMember) {
    throw Object.assign(new Error("You do not belong to that team"), { status: 403 });
  }
  return { tenantId: String(team._id), teamId: team._id };
}
