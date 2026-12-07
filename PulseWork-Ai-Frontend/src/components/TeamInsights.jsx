import { useEffect, useState } from "react";
import { apiRequest, getSession } from "@/data/api";
import { card, fieldClass, heading } from "@/theme";

function TeamInsights() {
  const user = getSession()?.user;
  const [teams, setTeams] = useState([]);
  const [teamId, setTeamId] = useState("");
  const [projects, setProjects] = useState([]);
  const [projectId, setProjectId] = useState("");
  const [teamData, setTeamData] = useState(null);
  const [projectData, setProjectData] = useState(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    apiRequest("/teams")
      .then(({ teams: results }) => {
        if (!active) return;
        const manageable = results.filter((team) => user?.role === "admin"
          || team.createdBy === user?.id
          || team.memberRoles?.some((member) => member.userId === user?.id
            && ["owner", "manager"].includes(member.role)));
        setTeams(manageable);
        setTeamId(manageable[0]?.id || "");
      })
      .catch((requestError) => { if (active) setError(requestError.message); });
    return () => { active = false; };
  }, [user?.id, user?.role]);

  useEffect(() => {
    if (!teamId) return undefined;
    let active = true;
    Promise.all([
      apiRequest(`/teams/${teamId}/insights`),
      apiRequest(`/projects?teamId=${encodeURIComponent(teamId)}`),
    ]).then(([teamResult, projectResult]) => {
      if (!active) return;
      setTeamData({ teamId, insights: teamResult.insights, workload: teamResult.workload });
      setProjects(projectResult.projects);
      setProjectId((current) => projectResult.projects.some((project) => project.id === current)
        ? current
        : projectResult.projects[0]?.id || "");
      setError("");
    }).catch((requestError) => {
      if (active) setError(requestError.message);
    });
    return () => { active = false; };
  }, [teamId]);

  useEffect(() => {
    if (!projectId) return undefined;
    let active = true;
    apiRequest(`/projects/${projectId}/insights`)
      .then(({ insights }) => { if (active) setProjectData({ projectId, insights }); })
      .catch((requestError) => { if (active) setError(requestError.message); });
    return () => { active = false; };
  }, [projectId]);

  if (!teams.length) return null;
  const currentTeamData = teamData?.teamId === teamId ? teamData : null;
  const currentProjectData = projectData?.projectId === projectId ? projectData : null;

  return (
    <section className={`${card} p-6`}>
      <h2 className={`mb-4 text-lg font-semibold ${heading}`}>Team and project insights</h2>
      {error && <p role="alert" className="mb-3 text-sm text-red-300">{error}</p>}
      <label className="mb-4 block text-sm text-mist/70">
        Team
        <select value={teamId} onChange={(event) => setTeamId(event.target.value)} className={`${fieldClass} mt-2`}>
          {teams.map((team) => <option key={team.id} value={team.id}>{team.name}</option>)}
        </select>
      </label>
      {currentTeamData ? (
        <>
          <dl className="grid grid-cols-3 gap-2 text-center">
            <div className="rounded-xl bg-mist/5 p-3"><dt className="text-xs text-mist/50">Overdue</dt><dd className="mt-1 text-xl font-semibold">{currentTeamData.insights.overdue}</dd></div>
            <div className="rounded-xl bg-mist/5 p-3"><dt className="text-xs text-mist/50">Completion</dt><dd className="mt-1 text-xl font-semibold">{currentTeamData.insights.completionRate}%</dd></div>
            <div className="rounded-xl bg-mist/5 p-3"><dt className="text-xs text-mist/50">On time</dt><dd className="mt-1 text-xl font-semibold">{currentTeamData.insights.onTimeRate}%</dd></div>
          </dl>
          <h3 className="mb-2 mt-5 text-sm font-semibold">Workload per member</h3>
          {currentTeamData.workload.length ? (
            <ul className="space-y-2">
              {currentTeamData.workload.map((item) => (
                <li key={item.employee.id} className="flex items-center justify-between gap-2 text-sm">
                  <span className="truncate">{item.employee.name}</span>
                  <span className="shrink-0 text-mist/50">{item.total} tasks · {item.overdue} overdue</span>
                </li>
              ))}
            </ul>
          ) : <p className="text-sm text-mist/50">No active team members have linked employee records.</p>}

          {projects.length > 0 && (
            <>
              <label className="mb-3 mt-5 block text-sm text-mist/70">
                Project
                <select value={projectId} onChange={(event) => setProjectId(event.target.value)} className={`${fieldClass} mt-2`}>
                  {projects.map((project) => <option key={project.id} value={project.id}>{project.title}</option>)}
                </select>
              </label>
              {currentProjectData && (
                <p className="text-sm text-mist/60">
                  {currentProjectData.insights.completionRate}% complete · {currentProjectData.insights.onTimeRate}% on time · {currentProjectData.insights.overdue} overdue
                </p>
              )}
            </>
          )}
        </>
      ) : <p className="text-sm text-mist/50">Loading team insights...</p>}
    </section>
  );
}

export default TeamInsights;
