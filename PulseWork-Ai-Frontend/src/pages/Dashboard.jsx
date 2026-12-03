import { useState } from "react";
import { Link } from "react-router-dom";
import { motion } from "framer-motion";
import { ListChecks, CheckCircle2, Clock, AlertTriangle, Circle, Trash2, Plus, CalendarDays } from "lucide-react";
import DashboardLayout from "@/components/DashboardLayout";
import FileUploads from "@/components/FileUploads";
import StatCard from "@/components/StatCard";
import { getSession } from "@/data/api";
import { useTasks, todayStr, formatDate } from "@/data/useTasks";
import { btn, card, heading } from "@/theme";

// Colour of each priority badge
const badge = {
  Low: "bg-teal-500/15 text-teal-300",
  Medium: "bg-amber-500/15 text-amber-300",
  High: "bg-red-500/15 text-red-300",
};

const greeting = () => {
  const h = new Date().getHours();
  return h < 12 ? "Good morning" : h < 17 ? "Good afternoon" : "Good evening";
};

function Dashboard() {
  const { tasks, loading, error, toggleTask, deleteTask } = useTasks();
  const [filter, setFilter] = useState("All"); // All | Pending | Done
  const today = todayStr();
  const userName = getSession()?.user?.name || "there";

  // ----- numbers for the cards -----
  const total = tasks.length;
  const done = tasks.filter((t) => t.done).length;
  const pending = total - done;
  const overdue = tasks.filter((t) => !t.done && t.dueDate < today).length;
  const percent = total ? Math.round((done / total) * 100) : 0;

  // ----- lists -----
  const shown = tasks.filter((t) => filter === "All" || (filter === "Pending" ? !t.done : t.done));
  const upcoming = tasks.filter((t) => !t.done).sort((a, b) => a.dueDate.localeCompare(b.dueDate)).slice(0, 3);

  // Open tasks per person
  const workload = Object.entries(
    tasks.filter((t) => !t.done).reduce((acc, t) => ({ ...acc, [t.assignedTo]: (acc[t.assignedTo] || 0) + 1 }), {})
  );
  const maxLoad = Math.max(1, ...workload.map(([, n]) => n));

  return (
    <DashboardLayout title={`${greeting()}, ${userName}`} subtitle="Here is what is happening with your tasks today.">

      {/* STAT CARDS */}
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard icon={ListChecks} label="Total tasks" value={total} delay={0} />
        <StatCard icon={CheckCircle2} label="Completed" value={done} delay={0.08} />
        <StatCard icon={Clock} label="Pending" value={pending} delay={0.16} />
        <StatCard icon={AlertTriangle} label="Overdue" value={overdue} delay={0.24} warn={overdue > 0} />
      </div>

      <div className="mt-6 grid gap-6 xl:grid-cols-3">

        {/* TASK LIST */}
        <section className={`${card} p-6 xl:col-span-2`}>
          <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
            <h2 className={`text-lg font-semibold ${heading}`}>My tasks</h2>
            <div className="flex items-center gap-2">
              {["All", "Pending", "Done"].map((f) => (
                <button key={f} onClick={() => setFilter(f)}
                  className={`rounded-full px-4 py-1.5 text-sm transition ${filter === f ? "bg-mist text-ink" : "text-mist/60 hover:bg-mist/10"}`}>
                  {f}
                </button>
              ))}
              <Link to="/tasks" className={`${btn.base} ${btn.primary} !px-4 !py-1.5`}><Plus size={16} /> New</Link>
            </div>
          </div>

          {error && <p role="alert" className="mb-4 rounded-xl bg-red-500/10 p-3 text-sm text-red-300">{error}</p>}
          {loading ? (
            <p className="py-12 text-center text-mist/50">Loading tasks...</p>
          ) : shown.length === 0 ? (
            <div className="py-12 text-center text-mist/50">
              <p>No tasks here yet.</p>
              <Link to="/tasks" className="mt-2 inline-block font-semibold text-mist hover:underline">Create your first task</Link>
            </div>
          ) : (
            <ul className="space-y-3">
              {shown.map((t, i) => (
                <motion.li key={t.id} layout initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: i * 0.04 }}
                  className="flex items-center gap-4 rounded-2xl border border-mist/10 bg-ink-deep/60 p-4">

                  {/* tick button */}
                  <button onClick={() => toggleTask(t.id)} aria-label="Mark done" className="shrink-0 text-mist/60 hover:text-mist">
                    {t.done ? <CheckCircle2 className="text-mist" /> : <Circle />}
                  </button>

                  <div className="min-w-0 flex-1">
                    <p className={`truncate font-medium ${t.done ? "text-mist/40 line-through" : ""}`}>{t.title}</p>
                    <p className="truncate text-sm text-mist/50">{t.description}</p>
                  </div>

                  {t.imageUrl && (
                    <a href={t.imageUrl} target="_blank" rel="noreferrer" aria-label={`Open image for ${t.title}`} className="shrink-0">
                      <img src={t.imageUrl} alt={`${t.title} attachment`} className="h-12 w-12 rounded-lg object-cover" />
                    </a>
                  )}

                  <span className="hidden items-center gap-2 text-sm text-mist/70 sm:flex">
                    <span className="flex h-7 w-7 items-center justify-center rounded-full bg-mist/15 text-xs font-bold">{t.assignedTo[0]}</span>
                    {t.assignedTo}
                  </span>

                  <span className={`hidden items-center gap-1 text-sm md:flex ${!t.done && t.dueDate < today ? "text-orange-400" : "text-mist/60"}`}>
                    <CalendarDays size={14} /> {formatDate(t.dueDate)}
                  </span>

                  <span className={`rounded-full px-3 py-1 text-xs font-semibold ${badge[t.priority]}`}>{t.priority}</span>

                  <button onClick={() => deleteTask(t.id)} aria-label="Delete task" className="text-mist/40 hover:text-red-400"><Trash2 size={16} /></button>
                </motion.li>
              ))}
            </ul>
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
            <p className="mt-2 text-sm text-mist/50">{done} of {total} tasks completed</p>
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
      <FileUploads />
    </DashboardLayout>
  );
}
export default Dashboard;
