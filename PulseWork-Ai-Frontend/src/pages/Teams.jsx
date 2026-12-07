import { useEffect, useState } from "react";
import DashboardLayout from "@/components/DashboardLayout";
import { apiRequest, getSession } from "@/data/api";
import { btn, card, fieldClass, heading } from "@/theme";

function Teams() {
  const isAdmin = getSession()?.user?.role === "admin";
  const [teams, setTeams] = useState([]);
  const [users, setUsers] = useState([]);
  const [selectedId, setSelectedId] = useState("");
  const [name, setName] = useState("");
  const [timeZone, setTimeZone] = useState("Asia/Kolkata");
  const [reviewEnabled, setReviewEnabled] = useState(false);
  const [newMemberId, setNewMemberId] = useState("");
  const [newMemberRole, setNewMemberRole] = useState("member");
  const [inviteEmail, setInviteEmail] = useState("");
  const [inviteRole, setInviteRole] = useState("member");
  const [inviteMessage, setInviteMessage] = useState("");
  const [error, setError] = useState("");

  const selectedTeam = teams.find((team) => team.id === selectedId);
  const currentUser = getSession()?.user;
  const canManageSelected = Boolean(selectedTeam && (currentUser?.role === "admin"
    || selectedTeam.createdBy === currentUser?.id
    || selectedTeam.memberRoles?.some((member) => member.userId === currentUser?.id
      && ["owner", "manager"].includes(member.role))
  ));

  const loadTeams = async () => {
    const { teams: savedTeams } = await apiRequest("/teams");
    setTeams(savedTeams);
    setSelectedId((current) => current || savedTeams[0]?.id || "");
  };

  useEffect(() => {
    let active = true;
    Promise.all([
      apiRequest("/teams"),
      isAdmin ? apiRequest("/admin/users") : Promise.resolve({ users: [] }),
    ]).then(([teamResponse, userResponse]) => {
      if (!active) return;
      setTeams(teamResponse.teams);
      setSelectedId(teamResponse.teams[0]?.id || "");
      setUsers(userResponse.users.filter((user) => user.isActive !== false));
    }).catch((requestError) => {
      if (active) setError(requestError.message);
    });
    return () => { active = false; };
  }, [isAdmin]);

  const createTeam = async (event) => {
    event.preventDefault();
    setError("");
    try {
      const { team } = await apiRequest("/teams", {
        method: "POST",
        body: JSON.stringify({ name, timeZone, reviewEnabled }),
      });
      setTeams((current) => [...current, team]);
      setSelectedId(team.id);
      setName("");
    } catch (requestError) {
      setError(requestError.message);
    }
  };

  const updateTeam = async (event) => {
    event.preventDefault();
    if (!selectedTeam) return;
    setError("");
    try {
      const { team } = await apiRequest(`/teams/${selectedTeam.id}`, {
        method: "PATCH",
        body: JSON.stringify({
          name: selectedTeam.name,
          timeZone: selectedTeam.timeZone,
          reviewEnabled: selectedTeam.reviewEnabled,
        }),
      });
      setTeams((current) => current.map((item) => item.id === team.id ? team : item));
    } catch (requestError) {
      setError(requestError.message);
    }
  };

  const updateSelectedTeam = (key, value) => {
    setTeams((current) => current.map((team) => team.id === selectedId
      ? { ...team, [key]: value }
      : team));
  };

  const updateMember = async (userId, role) => {
    setError("");
    try {
      await apiRequest(`/teams/${selectedTeam.id}/members`, {
        method: "POST",
        body: JSON.stringify({ userId, role }),
      });
      await loadTeams();
    } catch (requestError) {
      setError(requestError.message);
    }
  };

  const removeMember = async (userId) => {
    setError("");
    try {
      await apiRequest(`/teams/${selectedTeam.id}/members/${userId}`, { method: "DELETE" });
      await loadTeams();
    } catch (requestError) {
      setError(requestError.message);
    }
  };

  const addMember = async (event) => {
    event.preventDefault();
    if (!selectedTeam || !newMemberId) return;
    await updateMember(newMemberId, newMemberRole);
    setNewMemberId("");
  };

  const inviteMember = async (event) => {
    event.preventDefault();
    if (!selectedTeam || !inviteEmail) return;
    setError("");
    setInviteMessage("");
    try {
      const response = await apiRequest(`/teams/${selectedTeam.id}/invitations`, {
        method: "POST",
        body: JSON.stringify({ email: inviteEmail, role: inviteRole }),
      });
      setInviteMessage(response.message);
      setInviteEmail("");
    } catch (requestError) {
      setError(requestError.message);
    }
  };

  return (
    <DashboardLayout title="Teams" subtitle="Manage team membership, roles and workflow settings.">
      {error && <p role="alert" className="mb-4 rounded-xl bg-red-500/10 p-3 text-sm text-red-300">{error}</p>}
      {isAdmin && (
        <section className={`${card} mb-6 p-6`}>
          <h2 className={`mb-4 text-lg font-semibold ${heading}`}>Create a team</h2>
          <form onSubmit={createTeam} className="grid gap-4 md:grid-cols-2">
            <label className="text-sm text-mist/70">
              Team name
              <input value={name} onChange={(event) => setName(event.target.value)} minLength={2} maxLength={100} required className={`${fieldClass} mt-2`} />
            </label>
            <label className="text-sm text-mist/70">
              IANA timezone
              <input value={timeZone} onChange={(event) => setTimeZone(event.target.value)} required className={`${fieldClass} mt-2`} />
            </label>
            <label className="flex items-center gap-2 text-sm text-mist/70">
              <input type="checkbox" checked={reviewEnabled} onChange={(event) => setReviewEnabled(event.target.checked)} className="accent-violet-500" />
              Require review before completion
            </label>
            <button type="submit" className={`${btn.base} ${btn.primary}`}>Create team</button>
          </form>
        </section>
      )}

      <section className={`${card} p-6`}>
        <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
          <h2 className={`text-lg font-semibold ${heading}`}>Your teams</h2>
          <select aria-label="Select team" value={selectedId} onChange={(event) => setSelectedId(event.target.value)} className={`${fieldClass} max-w-sm`}>
            <option value="">Choose a team</option>
            {teams.map((team) => <option key={team.id} value={team.id}>{team.name}</option>)}
          </select>
        </div>
        {!selectedTeam ? <p className="text-sm text-mist/50">No teams are available to your account.</p> : (
          <>
            {canManageSelected ? (
              <form onSubmit={updateTeam} className="mb-5 grid gap-4 border-b border-mist/10 pb-5 md:grid-cols-2">
                <label className="text-sm text-mist/70">
                  Team name
                  <input value={selectedTeam.name} onChange={(event) => updateSelectedTeam("name", event.target.value)}
                    required minLength={2} maxLength={100} className={`${fieldClass} mt-2`} />
                </label>
                <label className="text-sm text-mist/70">
                  IANA timezone
                  <input value={selectedTeam.timeZone || "Asia/Kolkata"} onChange={(event) => updateSelectedTeam("timeZone", event.target.value)}
                    required className={`${fieldClass} mt-2`} />
                </label>
                <label className="flex items-center gap-2 text-sm text-mist/70">
                  <input type="checkbox" checked={Boolean(selectedTeam.reviewEnabled)}
                    onChange={(event) => updateSelectedTeam("reviewEnabled", event.target.checked)} className="accent-violet-500" />
                  Require review before completion
                </label>
                <button type="submit" className={`${btn.base} ${btn.primary}`}>Save team settings</button>
              </form>
            ) : (
              <p className="mb-4 text-sm text-mist/60">
                Timezone: {selectedTeam.timeZone || "Asia/Kolkata"} · Review {selectedTeam.reviewEnabled ? "required" : "optional"}
              </p>
            )}
            <ul className="divide-y divide-mist/10">
              {(selectedTeam.memberRoles || []).map((member) => {
                const user = users.find((item) => item.id === member.userId);
                return (
                  <li key={member.userId} className="flex flex-wrap items-center justify-between gap-3 py-3">
                    <span className="text-sm">{user?.name || user?.email || member.userId}</span>
                    <div className="flex items-center gap-2">
                      <select aria-label={`Role for ${user?.email || member.userId}`} value={member.role}
                        disabled={!isAdmin || member.role === "owner"}
                        onChange={(event) => updateMember(member.userId, event.target.value)}
                        className={`${fieldClass} w-36`}>
                        <option value="manager">Manager</option>
                        <option value="member">Member</option>
                      </select>
                      {isAdmin && member.role !== "owner" && (
                        <button type="button" onClick={() => removeMember(member.userId)} className="rounded-lg px-3 py-2 text-sm text-red-300 hover:bg-red-500/10">
                          Remove
                        </button>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
            {canManageSelected && (
              <form onSubmit={inviteMember} className="mt-5 flex flex-wrap gap-3 border-t border-mist/10 pt-5">
                <input aria-label="Invite by email" type="email" value={inviteEmail}
                  onChange={(event) => setInviteEmail(event.target.value)} required placeholder="teammate@example.com"
                  className={`${fieldClass} min-w-56 flex-1`} />
                <select aria-label="Invitation role" value={inviteRole}
                  onChange={(event) => setInviteRole(event.target.value)} className={`${fieldClass} w-36`}>
                  <option value="member">Member</option>
                  <option value="manager">Manager</option>
                </select>
                <button type="submit" className={`${btn.base} ${btn.primary}`}>Invite by email</button>
                {inviteMessage && <p role="status" className="w-full text-sm text-mist/70">{inviteMessage}</p>}
              </form>
            )}
            {isAdmin && (
              <form onSubmit={addMember} className="mt-5 flex flex-wrap gap-3 border-t border-mist/10 pt-5">
                <select aria-label="Select member" value={newMemberId} onChange={(event) => setNewMemberId(event.target.value)} required className={`${fieldClass} min-w-56 flex-1`}>
                  <option value="">Choose active user</option>
                  {users.filter((user) => !(selectedTeam.memberRoles || []).some((member) => member.userId === user.id))
                    .map((user) => <option key={user.id} value={user.id}>{user.name} · {user.email}</option>)}
                </select>
                <select aria-label="New member role" value={newMemberRole} onChange={(event) => setNewMemberRole(event.target.value)} className={`${fieldClass} w-36`}>
                  <option value="member">Member</option>
                  <option value="manager">Manager</option>
                </select>
                <button type="submit" disabled={!newMemberId} className={`${btn.base} ${btn.primary}`}>Add member</button>
              </form>
            )}
          </>
        )}
      </section>
    </DashboardLayout>
  );
}

export default Teams;
