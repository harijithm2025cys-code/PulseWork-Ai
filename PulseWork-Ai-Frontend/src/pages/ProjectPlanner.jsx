import { useEffect, useState } from "react";
import DashboardLayout from "@/components/DashboardLayout";
import { apiRequest, getSession } from "@/data/api";
import { btn, card, fieldClass, heading } from "@/theme";

function ProjectPlanner() {
  const sessionUser = getSession()?.user;
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [targetDate, setTargetDate] = useState("");
  const [syllabus, setSyllabus] = useState(null);
  const [teams, setTeams] = useState([]);
  const [teamId, setTeamId] = useState("");
  const [employees, setEmployees] = useState([]);
  const [plan, setPlan] = useState(null);
  const [selected, setSelected] = useState([]);
  const [assignees, setAssignees] = useState({});
  const [loadingTeams, setLoadingTeams] = useState(true);
  const [loadedEmployeeTeamId, setLoadedEmployeeTeamId] = useState("");
  const [generating, setGenerating] = useState(false);
  const [saving, setSaving] = useState(false);
  const [savedCount, setSavedCount] = useState(0);
  const [error, setError] = useState("");

  const selectedTeam = teams.find((team) => team.id === teamId);
  const canAssign = Boolean(selectedTeam && (sessionUser?.role === "admin"
    ||
    selectedTeam.createdBy === sessionUser?.id
    || selectedTeam.memberRoles?.some((member) => member.userId === sessionUser?.id
      && ["owner", "manager"].includes(member.role))
  ));
  const loadingEmployees = canAssign && loadedEmployeeTeamId !== teamId;

  useEffect(() => {
    let active = true;
    apiRequest("/teams")
      .then(({ teams: results }) => {
        if (!active) return;
        setTeams(results);
        setTeamId((current) => current || results[0]?.id || "");
      })
      .catch((requestError) => { if (active) setError(requestError.message); })
      .finally(() => { if (active) setLoadingTeams(false); });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (!canAssign) return undefined;
    let active = true;
    apiRequest("/employees?status=active&assignable=true")
      .then(({ employees: results }) => {
        if (active) {
          const memberIds = new Set([
            selectedTeam?.createdBy,
            ...(selectedTeam?.members || []),
            ...(selectedTeam?.memberRoles || []).map((member) => member.userId),
          ]);
          setEmployees(results.filter((employee) => memberIds.has(employee.userId)));
        }
      })
      .catch((requestError) => { if (active) setError(requestError.message); })
      .finally(() => { if (active) setLoadedEmployeeTeamId(selectedTeam.id); });
    return () => { active = false; };
  }, [canAssign, selectedTeam]);

  const createPlan = async (event) => {
    event.preventDefault();
    setError("");
    setPlan(null);
    setSavedCount(0);
    setGenerating(true);
    try {
      const body = new FormData();
      body.append("title", title);
      if (description.trim()) body.append("description", description);
      if (targetDate) body.append("targetDate", targetDate);
      if (syllabus) body.append("syllabus", syllabus);
      const { plan: generatedPlan } = await apiRequest("/ai/project-plan", { method: "POST", body });
      setPlan(generatedPlan);
      setSelected(generatedPlan.tasks.map((_, index) => index));
      setAssignees({});
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setGenerating(false);
    }
  };

  const saveApprovedTasks = async () => {
    const approved = plan?.tasks.filter((_, index) => selected.includes(index)) || [];
    if (!approved.length) {
      setError("Select at least one task to approve.");
      return;
    }
    setError("");
    setSaving(true);
    try {
      const { project } = await apiRequest("/projects", {
        method: "POST",
        body: JSON.stringify({ title: plan.projectTitle, teamId, ...(targetDate && { targetDate }) }),
      });
      const tasks = plan.tasks
        .map((task, index) => ({ task, index }))
        .filter(({ index }) => selected.includes(index))
        .map(({ task, index }) => ({
          title: task.title,
          description: task.description,
          ...(canAssign && assignees[index] ? { assignedTo: assignees[index] } : {}),
          priority: task.priority,
          dueDate: task.dueDate,
          subtasks: task.subtasks.map((subtask) => ({ title: subtask, done: false })),
        }));
      const { tasks: savedTasks } = await apiRequest(`/projects/${project.id}/tasks/bulk`, {
        method: "POST",
        body: JSON.stringify({ tasks }),
      });
      setSavedCount(savedTasks.length);
      setPlan(null);
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <DashboardLayout title="AI project planner" subtitle="Generate a draft plan, review it, then choose which tasks to save.">
      {error && <p role="alert" className="mb-4 rounded-xl bg-red-500/10 p-3 text-sm text-red-300">{error}</p>}
      {savedCount > 0 && <p role="status" className="mb-4 rounded-xl bg-emerald-500/10 p-3 text-sm text-emerald-200">{savedCount} approved tasks saved.</p>}
      <section className={`${card} p-6`}>
        <form onSubmit={createPlan} className="grid gap-4 md:grid-cols-2">
          <label className="text-sm text-mist/70 md:col-span-2">
            Team
            <select value={teamId} onChange={(event) => setTeamId(event.target.value)} required disabled={loadingTeams}
              className={`${fieldClass} mt-2`}>
              <option value="">{loadingTeams ? "Loading teams..." : "Choose a team"}</option>
              {teams.map((team) => <option key={team.id} value={team.id}>{team.name}</option>)}
            </select>
            {!loadingTeams && teams.length === 0 && <span className="mt-2 block text-xs text-amber-200">Create or join a team before planning a project.</span>}
          </label>
          <label className="text-sm text-mist/70">
            Project title
            <input value={title} onChange={(event) => setTitle(event.target.value)} minLength={3} maxLength={120} required className={`${fieldClass} mt-2`} />
          </label>
          <label className="text-sm text-mist/70">
            Target date (optional)
            <input type="date" value={targetDate} onChange={(event) => setTargetDate(event.target.value)} className={`${fieldClass} mt-2`} />
          </label>
          <label className="text-sm text-mist/70 md:col-span-2">
            Project description
            <textarea value={description} onChange={(event) => setDescription(event.target.value)} maxLength={8000} rows={4} className={`${fieldClass} mt-2`} placeholder="Describe the project goals, constraints and important milestones." />
          </label>
          <label className="text-sm text-mist/70 md:col-span-2">
            Syllabus PDF (optional, max 5 MB)
            <input type="file" accept="application/pdf" onChange={(event) => setSyllabus(event.target.files?.[0] || null)} className="mt-2 block w-full text-sm text-mist/70 file:mr-3 file:rounded-lg file:border-0 file:bg-mist/10 file:px-3 file:py-2 file:text-mist" />
          </label>
          <p className="text-xs text-mist/50 md:col-span-2">The PDF text is sent to the configured AI provider. Generated tasks are drafts and are not saved until you approve them below.</p>
          <button type="submit" disabled={generating || loadingTeams || !teamId} className={`${btn.base} ${btn.primary} md:col-span-2 disabled:opacity-60`}>
            {generating ? "Generating draft..." : "Generate draft plan"}
          </button>
        </form>
      </section>

      {plan && (
        <section className={`${card} mt-6 p-6`}>
          <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className={`text-xl font-semibold ${heading}`}>{plan.projectTitle}</h2>
              <p className="mt-1 text-sm text-mist/50">
                Review every suggestion. Nothing is saved until you approve tasks.
                {!canAssign && " Saved tasks will be unassigned. Team managers and owners can assign employees."}
              </p>
            </div>
            <button type="button" onClick={saveApprovedTasks} disabled={saving || loadingEmployees || !teamId}
              className={`${btn.base} ${btn.primary} disabled:opacity-60`}>
              {saving ? `Saving ${savedCount}...` : "Save approved tasks"}
            </button>
          </div>
          <ul className="space-y-4">
            {plan.tasks.map((task, index) => (
              <li key={`${task.title}-${index}`} className="rounded-2xl border border-mist/10 bg-ink-deep/60 p-4">
                <div className="flex items-start gap-3">
                  <input type="checkbox" checked={selected.includes(index)}
                    onChange={(event) => setSelected((current) => event.target.checked
                      ? [...current, index]
                      : current.filter((value) => value !== index))}
                    aria-label={`Approve ${task.title}`} className="mt-1 accent-violet-500" />
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap justify-between gap-2">
                      <h3 className="font-semibold">{task.title}</h3>
                      <span className="text-xs text-mist/50">{task.priority} · Due {task.dueDate}</span>
                    </div>
                    <div className="mt-3 grid gap-3 md:grid-cols-2">
                      <label className="text-sm text-mist/70">
                        Title
                        <input value={task.title} onChange={(event) => setPlan((current) => ({
                          ...current,
                          tasks: current.tasks.map((item, taskIndex) => taskIndex === index ? { ...item, title: event.target.value } : item),
                        }))} className={`${fieldClass} mt-1`} />
                      </label>
                      <label className="text-sm text-mist/70">
                        Due date
                        <input type="date" value={task.dueDate} onChange={(event) => setPlan((current) => ({
                          ...current,
                          tasks: current.tasks.map((item, taskIndex) => taskIndex === index ? { ...item, dueDate: event.target.value } : item),
                        }))} className={`${fieldClass} mt-1`} />
                      </label>
                      <label className="text-sm text-mist/70 md:col-span-2">
                        Description
                        <textarea value={task.description} onChange={(event) => setPlan((current) => ({
                          ...current,
                          tasks: current.tasks.map((item, taskIndex) => taskIndex === index ? { ...item, description: event.target.value } : item),
                        }))} rows={3} className={`${fieldClass} mt-1`} />
                      </label>
                      <label className="text-sm text-mist/70">
                        Priority
                        <select value={task.priority} onChange={(event) => setPlan((current) => ({
                          ...current,
                          tasks: current.tasks.map((item, taskIndex) => taskIndex === index ? { ...item, priority: event.target.value } : item),
                        }))} className={`${fieldClass} mt-1`}>
                          {["Low", "Medium", "High"].map((priority) => <option key={priority}>{priority}</option>)}
                        </select>
                      </label>
                      <label className="text-sm text-mist/70">
                        Subtasks (one per line)
                        <textarea value={task.subtasks.join("\n")} onChange={(event) => setPlan((current) => ({
                          ...current,
                          tasks: current.tasks.map((item, taskIndex) => taskIndex === index
                            ? { ...item, subtasks: event.target.value.split("\n").filter((line) => line.trim()) }
                            : item),
                        }))} rows={3} className={`${fieldClass} mt-1`} />
                      </label>
                    </div>
                    {canAssign && (
                      <label className="mt-4 block max-w-md text-sm text-mist/70">
                        Assign to (optional)
                        <select value={assignees[index] || ""} onChange={(event) => setAssignees((current) => ({ ...current, [index]: event.target.value }))} className={`${fieldClass} mt-2`}>
                          <option value="">{loadingEmployees ? "Loading employees..." : "Leave unassigned"}</option>
                          {employees.map((employee) => (
                            <option key={employee.id} value={employee.id}>{employee.name} · {employee.department} · {employee.designation || employee.role}</option>
                          ))}
                        </select>
                      </label>
                    )}
                  </div>
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}
    </DashboardLayout>
  );
}

export default ProjectPlanner;
