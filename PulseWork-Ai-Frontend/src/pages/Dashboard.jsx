import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { motion } from "framer-motion";
import { ListChecks, CheckCircle2, Clock, AlertTriangle, Trash2, Plus, CalendarDays, Pencil } from "lucide-react";
import DashboardLayout from "@/components/DashboardLayout";
import DocumentQA from "@/components/DocumentQA";
import FileUploads from "@/components/FileUploads";
import NotificationCenter from "@/components/NotificationCenter";
import StatCard from "@/components/StatCard";
import TeamInsights from "@/components/TeamInsights";
import { apiBlob, apiRequest, getSession } from "@/data/api";
import { useTasks, todayStr, formatDate } from "@/data/useTasks";
import { btn, card, heading } from "@/theme";

// Colour of each priority badge
const badge = {
  Low: "bg-teal-500/15 text-teal-300",
  Medium: "bg-amber-500/15 text-amber-300",
  High: "bg-red-500/15 text-red-300",
};
const statuses = ["Pending", "In Progress", "Review", "Completed"];
const statusBadge = {
  Pending: "text-mist/70",
  "In Progress": "text-amber-300",
  Review: "text-violet-300",
  Completed: "text-emerald-300",
};
const allowedNextStatuses = (status, reviewEnabled) => ({
  Pending: ["Pending", "In Progress"],
  "In Progress": ["In Progress", reviewEnabled ? "Review" : "Completed"],
  Review: ["Review", "Completed"],
  Completed: ["Completed", "In Progress"],
}[status] || ["Pending"]);

function TaskImage({ path, title }) {
  const [src, setSrc] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    let objectUrl;
    apiBlob(path)
      .then((blob) => {
        const nextUrl = URL.createObjectURL(blob);
        if (active) {
          objectUrl = nextUrl;
          setSrc(nextUrl);
        } else {
          URL.revokeObjectURL(nextUrl);
        }
      })
      .catch((requestError) => {
        if (active) setError(requestError.message);
      });
    return () => {
      active = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [path]);

  if (error) return <span role="alert" className="text-xs text-red-300">{error}</span>;
  if (!src) return null;
  return (
    <a href={src} target="_blank" rel="noreferrer" aria-label={`Open image for ${title}`} className="shrink-0">
      <img src={src} alt={`${title} attachment`} className="h-12 w-12 rounded-lg object-cover" />
    </a>
  );
}

const greeting = () => {
  const h = new Date().getHours();
  return h < 12 ? "Good morning" : h < 17 ? "Good afternoon" : "Good evening";
};

function Dashboard() {
  const session = getSession();
  const isAdmin = session?.user?.role === "admin";
  const [scope, setScope] = useState(isAdmin ? "team" : "mine");
  const [teams, setTeams] = useState([]);
  const [teamError, setTeamError] = useState("");
  const [filter, setFilter] = useState("All");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const { tasks, pagination, loading, error, updateTaskStatus, deleteTask } = useTasks(scope, {
    search,
    status: filter,
    page,
    limit: 20,
  });
  const today = todayStr();
  const userName = session?.user?.name || "there";

  useEffect(() => {
    let active = true;
    apiRequest("/teams")
      .then(({ teams: results }) => { if (active) setTeams(results); })
      .catch((requestError) => { if (active) setTeamError(requestError.message); });
    return () => { active = false; };
  }, []);

  const total = tasks.length;
  const completed = tasks.filter((task) => task.status === "Completed" || task.done).length;
  const inProgress = tasks.filter((task) => task.status === "In Progress").length;
  const pending = tasks.filter((task) => !task.status || task.status === "Pending").length;
  const overdue = tasks.filter((task) => task.status !== "Completed" && !task.done && task.dueDate < today).length;
  const percent = total ? Math.round((completed / total) * 100) : 0;

  const shown = tasks.filter((task) => filter === "All" || (task.status || (task.done ? "Completed" : "Pending")) === filter);
  const upcoming = tasks.filter((task) => task.status !== "Completed" && !task.done)
    .sort((a, b) => a.dueDate.localeCompare(b.dueDate)).slice(0, 3);

  const workload = Object.entries(
    tasks.filter((task) => task.status !== "Completed" && !task.done).reduce((acc, task) => {
      const name = task.assignedTo?.name || "Unassigned";
      return { ...acc, [name]: (acc[name] || 0) + 1 };
    }, {})
  );
  const maxLoad = Math.max(1, ...workload.map(([, n]) => n));
  const scopes = [
    { id: "mine", label: "My Tasks" },
    { id: "created", label: "Created By Me" },
    { id: "assigned", label: "Assigned Tasks" },
    ...(isAdmin || teams.some((team) => team.createdBy === session?.user?.id
      || team.memberRoles?.some((member) => member.userId === session?.user?.id
        && ["owner", "manager"].includes(member.role)))
      ? [{ id: "team", label: "All Team Tasks" }]
      : []),
  ];
  const currentScope = scopes.find((item) => item.id === scope)?.label || "My Tasks";

  return (
    <DashboardLayout title={`${greeting()}, ${userName}`} subtitle="Here is what is happening with your tasks today.">

      {/* STAT CARDS */}
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-5">
        <StatCard icon={ListChecks} label="Total tasks" value={total} delay={0} />
        <StatCard icon={Clock} label="Pending" value={pending} delay={0.08} />
        <StatCard icon={Clock} label="In progress" value={inProgress} delay={0.16} />
        <StatCard icon={CheckCircle2} label="Completed" value={completed} delay={0.24} />
        <StatCard icon={AlertTriangle} label="Overdue" value={overdue} delay={0.32} warn={overdue > 0} />
      </div>

      <div className="mt-6 grid gap-6 xl:grid-cols-3">

        {/* TASK LIST */}
        <section className={`${card} p-6 xl:col-span-2`}>
          <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className={`text-lg font-semibold ${heading}`}>{currentScope}</h2>
              <nav className="mt-3 flex flex-wrap gap-2" aria-label="Task scope">
                {scopes.map((item) => (
                  <button key={item.id} onClick={() => { setScope(item.id); setPage(1); }}
                    className={`rounded-full px-3 py-1.5 text-xs transition ${scope === item.id ? "bg-mist text-ink" : "text-mist/60 hover:bg-mist/10"}`}>
                    {item.label}
                  </button>
                ))}
              </nav>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <input
                type="search"
                value={search}
                onChange={(event) => { setSearch(event.target.value); setPage(1); }}
                placeholder="Search tasks..."
                aria-label="Search tasks"
                className="rounded-full border border-mist/15 bg-ink px-3 py-1.5 text-sm text-mist placeholder:text-mist/40"
              />
              {["All", ...statuses].map((f) => (
                <button key={f} onClick={() => { setFilter(f); setPage(1); }}
                  className={`rounded-full px-4 py-1.5 text-sm transition ${filter === f ? "bg-mist text-ink" : "text-mist/60 hover:bg-mist/10"}`}>
                  {f}
                </button>
              ))}
              {isAdmin && (
                <Link to="/tasks" className={`${btn.base} ${btn.primary} !px-4 !py-1.5`}><Plus size={16} /> New</Link>
              )}
            </div>
          </div>

          {error && <p role="alert" className="mb-4 rounded-xl bg-red-500/10 p-3 text-sm text-red-300">{error}</p>}
          {teamError && <p role="alert" className="mb-4 rounded-xl bg-red-500/10 p-3 text-sm text-red-300">{teamError}</p>}
          {loading ? (
            <p className="py-12 text-center text-mist/50">Loading tasks...</p>
          ) : shown.length === 0 ? (
            <div className="py-12 text-center text-mist/50">
              <p>No tasks here yet.</p>
              {isAdmin && (
                <Link to="/tasks" className="mt-2 inline-block font-semibold text-mist hover:underline">Create your first task</Link>
              )}
            </div>
          ) : (
            <ul className="space-y-3">
              {shown.map((t, i) => {
                const taskTeam = teams.find((team) => team.id === t.teamId);
                const canManageTask = isAdmin
                  || t.createdBy === session?.user?.id
                  || taskTeam?.createdBy === session?.user?.id
                  || taskTeam?.memberRoles?.some((member) => member.userId === session?.user?.id
                    && ["owner", "manager"].includes(member.role));
                return (
                <motion.li key={t.id} layout initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: i * 0.04 }}
                  className="flex items-center gap-4 rounded-2xl border border-mist/10 bg-ink-deep/60 p-4">

                  <div className="min-w-0 flex-1">
                    <Link to={`/tasks/${t.id}`} className={`block truncate font-medium hover:underline ${t.status === "Completed" || t.done ? "text-mist/40 line-through" : ""}`}>{t.title}</Link>
                    <p className="truncate text-sm text-mist/50">{t.description}</p>
                  </div>

                  {t.imageUrl && (
                    <TaskImage path={t.imageUrl} title={t.title} />
                  )}

                  <span className="hidden items-center gap-2 text-sm text-mist/70 sm:flex">
                    <span className="flex h-7 w-7 items-center justify-center rounded-full bg-mist/15 text-xs font-bold">{t.assignedTo?.name?.[0] || "—"}</span>
                    {t.assignedTo?.name || "Unassigned"}
                  </span>

                  <span className={`hidden items-center gap-1 text-sm md:flex ${t.status !== "Completed" && !t.done && t.dueDate < today ? "text-orange-400" : "text-mist/60"}`}>
                    <CalendarDays size={14} /> {formatDate(t.dueDate)}
                  </span>

                  <span className={`rounded-full px-3 py-1 text-xs font-semibold ${badge[t.priority]}`}>{t.priority}</span>

                  <label className={`text-xs ${statusBadge[t.status] || statusBadge.Pending}`}>
                    <span className="sr-only">Status for {t.title}</span>
                    <select value={t.status || (t.done ? "Completed" : "Pending")} onChange={(event) => updateTaskStatus(t.id, event.target.value)}
                      className="max-w-32 rounded-lg border border-mist/10 bg-ink px-2 py-2 text-xs">
                      {allowedNextStatuses(t.status || (t.done ? "Completed" : "Pending"),
                        teams.find((team) => team.id === t.teamId)?.reviewEnabled).map((status) => (
                        <option key={status} value={status}>{status}</option>
                      ))}
                    </select>
                  </label>
                  {canManageTask && (
                    <>
                      <Link to={`/tasks/${t.id}/edit`} aria-label={`Edit ${t.title}`} className="text-mist/40 hover:text-mist"><Pencil size={16} /></Link>
                      <button onClick={() => deleteTask(t.id)} aria-label={`Delete ${t.title}`} className="text-mist/40 hover:text-red-400"><Trash2 size={16} /></button>
                    </>
                  )}
                </motion.li>
                );
              })}
            </ul>
          )}
          {pagination.totalPages > 1 && (
            <div className="mt-5 flex items-center justify-between text-xs text-mist/60">
              <span>Page {pagination.page} of {pagination.totalPages} ({pagination.total} tasks)</span>
              <div className="flex gap-2">
                <button
                  type="button"
                  disabled={pagination.page <= 1}
                  onClick={() => setPage((current) => Math.max(1, current - 1))}
                  className="rounded-lg border border-mist/15 px-3 py-1.5 disabled:opacity-40"
                >
                  Previous
                </button>
                <button
                  type="button"
                  disabled={pagination.page >= pagination.totalPages}
                  onClick={() => setPage((current) => current + 1)}
                  className="rounded-lg border border-mist/15 px-3 py-1.5 disabled:opacity-40"
                >
                  Next
                </button>
              </div>
            </div>
          )}
        </section>

        {/* RIGHT COLUMN */}
        <div className="space-y-6">

          <section className={`${card} p-6`}>
            <h2 className={`text-lg font-semibold ${heading}`}>Overall progress</h2>
            <p className={`mt-3 text-4xl font-bold ${heading}`}>{percent}%</p>
            <div className="mt-3 h-2.5 overflow-hidden rounded-full bg-mist/15">
              <motion.div className="h-full rounded-full bg-mist" initial={{ width: 0 }} animate={{ width: `${percent}%` }} transition={{ duration: 0.8 }} />
            </div>
            <p className="mt-2 text-sm text-mist/50">{completed} of {total} tasks completed</p>
          </section>

          <section className={`${card} p-6`}>
            <h2 className={`mb-4 text-lg font-semibold ${heading}`}>Upcoming deadlines</h2>
            {upcoming.length === 0 ? <p className="text-sm text-mist/50">Nothing due. Enjoy the calm.</p> : (
              <ul className="space-y-3">
                {upcoming.map((t) => (
                  <li key={t.id} className="flex items-center justify-between gap-3 text-sm">
                    <span className="truncate">{t.title}</span>
                    <span className={t.dueDate < today ? "text-orange-400" : "text-mist/60"}>{formatDate(t.dueDate)}</span>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <NotificationCenter />
          <TeamInsights />

          <section className={`${card} p-6`}>
            <h2 className={`mb-4 text-lg font-semibold ${heading}`}>Team workload</h2>
            {workload.length === 0 ? <p className="text-sm text-mist/50">No open tasks.</p> : (
              <ul className="space-y-4">
                {workload.map(([name, count]) => (
                  <li key={name}>
                    <div className="mb-1 flex justify-between text-sm"><span>{name}</span><span className="text-mist/60">{count} open</span></div>
                    <div className="h-2 overflow-hidden rounded-full bg-mist/15">
                      <motion.div className="h-full rounded-full bg-mist" initial={{ width: 0 }} animate={{ width: `${(count / maxLoad) * 100}%` }} transition={{ duration: 0.8 }} />
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      </div>
      <DocumentQA teams={teams} />
      <FileUploads />
    </DashboardLayout>
  );
}
export default Dashboard;
