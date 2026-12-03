import { useEffect, useState } from "react";
import DashboardLayout from "@/components/DashboardLayout";
import { apiRequest } from "@/data/api";
import { btn, card, fieldClass, heading } from "@/theme";

function ProjectPlanner() {
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [targetDate, setTargetDate] = useState("");
  const [syllabus, setSyllabus] = useState(null);
  const [employees, setEmployees] = useState([]);
  const [plan, setPlan] = useState(null);
  const [selected, setSelected] = useState([]);
  const [assignees, setAssignees] = useState({});
  const [loadingEmployees, setLoadingEmployees] = useState(true);
  const [generating, setGenerating] = useState(false);
  const [saving, setSaving] = useState(false);
  const [savedCount, setSavedCount] = useState(0);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    apiRequest("/employees?status=active&assignable=true")
      .then(({ employees: results }) => { if (active) setEmployees(results); })
      .catch((requestError) => { if (active) setError(requestError.message); })
      .finally(() => { if (active) setLoadingEmployees(false); });
    return () => { active = false; };
  }, []);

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
    if (selected.some((index) => !assignees[index])) {
      setError("Choose an employee for every approved task.");
      return;
    }
    setError("");
    setSaving(true);
    let saved = 0;
    try {
      for (const [index, task] of plan.tasks.entries()) {
        if (!selected.includes(index)) continue;
        const subtaskText = task.subtasks.length ? `\n\nSubtasks:\n${task.subtasks.map((item) => `- ${item}`).join("\n")}` : "";
        await apiRequest("/tasks", {
          method: "POST",
          body: JSON.stringify({
            title: task.title,
            description: `${task.description}${subtaskText}`.slice(0, 1000),
            assignedTo: assignees[index],
            priority: task.priority,
            dueDate: task.dueDate,
          }),
        });
        saved += 1;
        setSavedCount(saved);
      }
      setPlan(null);
    } catch (requestError) {
      setError(saved ? `${saved} tasks were saved; the next task failed: ${requestError.message}` : requestError.message);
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
          <button type="submit" disabled={generating} className={`${btn.base} ${btn.primary} md:col-span-2 disabled:opacity-60`}>
            {generating ? "Generating draft..." : "Generate draft plan"}
          </button>
        </form>
      </section>

      {plan && (
        <section className={`${card} mt-6 p-6`}>
          <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className={`text-xl font-semibold ${heading}`}>{plan.projectTitle}</h2>
              <p className="mt-1 text-sm text-mist/50">Review every suggestion. Nothing is saved until you approve tasks.</p>
            </div>
            <button type="button" onClick={saveApprovedTasks} disabled={saving || loadingEmployees}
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
                    <p className="mt-2 text-sm text-mist/70">{task.description}</p>
                    {task.subtasks.length > 0 && (
                      <ul className="mt-3 list-disc space-y-1 pl-5 text-sm text-mist/60">
                        {task.subtasks.map((subtask) => <li key={subtask}>{subtask}</li>)}
                      </ul>
                    )}
                    <label className="mt-4 block max-w-md text-sm text-mist/70">
                      Assign to
                      <select value={assignees[index] || ""} onChange={(event) => setAssignees((current) => ({ ...current, [index]: event.target.value }))} className={`${fieldClass} mt-2`}>
                        <option value="">{loadingEmployees ? "Loading employees..." : "Choose an employee"}</option>
                        {employees.map((employee) => (
                          <option key={employee.id} value={employee.id}>{employee.name} · {employee.department} · {employee.designation || employee.role}</option>
                        ))}
                      </select>
                    </label>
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
