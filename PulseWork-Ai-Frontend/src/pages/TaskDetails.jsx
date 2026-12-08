import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import DashboardLayout from "@/components/DashboardLayout";
import { apiRequest, getSession } from "@/data/api";
import { formatDate } from "@/data/useTasks";
import { useRealtime } from "@/context/useRealtime";
import { btn, card, fieldClass, heading } from "@/theme";

function TaskDetails() {
  const { taskId } = useParams();
  const session = getSession();
  const { socket, connectionVersion } = useRealtime();
  const [task, setTask] = useState(null);
  const [team, setTeam] = useState(null);
  const [comments, setComments] = useState([]);
  const [activity, setActivity] = useState([]);
  const [commentBody, setCommentBody] = useState("");
  const [loading, setLoading] = useState(true);
  const [savingSubtask, setSavingSubtask] = useState(false);
  const [postingComment, setPostingComment] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    Promise.all([
      apiRequest(`/tasks/${taskId}`),
      apiRequest(`/tasks/${taskId}/comments`),
      apiRequest(`/tasks/${taskId}/activity`),
      apiRequest("/teams"),
    ]).then(([taskRes, commentsRes, activityRes, teamsRes]) => {
      if (!active) return;
      setTask(taskRes.task);
      setComments(commentsRes.comments);
      setActivity(activityRes.activity);
      setTeam(teamsRes.teams.find((item) => item.id === taskRes.task.teamId) || null);
      setError("");
    }).catch((requestError) => {
      if (active) setError(requestError.message);
    }).finally(() => {
      if (active) setLoading(false);
    });
    return () => { active = false; };
  }, [taskId, connectionVersion]);

  useEffect(() => {
    if (!socket) return undefined;
    const onCommentCreated = (payload) => {
      if (payload?.taskId !== taskId || !payload.comment) return;
      setComments((current) => (
        current.some((item) => item.id === payload.comment.id)
          ? current
          : [...current, payload.comment]
      ));
      apiRequest(`/tasks/${taskId}/activity`)
        .then(({ activity: items }) => setActivity(items))
        .catch(() => {});
    };
    const onTaskUpdated = (payload) => {
      if (payload?.taskId !== taskId) return;
      Promise.all([
        apiRequest(`/tasks/${taskId}`),
        apiRequest(`/tasks/${taskId}/activity`),
      ]).then(([taskRes, activityRes]) => {
        setTask(taskRes.task);
        setActivity(activityRes.activity);
      }).catch(() => {});
    };
    socket.on("comment:created", onCommentCreated);
    socket.on("task:updated", onTaskUpdated);
    return () => {
      socket.off("comment:created", onCommentCreated);
      socket.off("task:updated", onTaskUpdated);
    };
  }, [socket, taskId]);

  const canManageTask = Boolean(task && (
    session?.user?.role === "admin"
    || task.createdBy === session?.user?.id
    || team?.createdBy === session?.user?.id
    || team?.memberRoles?.some((member) => member.userId === session?.user?.id && ["owner", "manager"].includes(member.role))
  ));

  const toggleSubtask = async (index) => {
    if (!task || !canManageTask || savingSubtask) return;
    const nextSubtasks = (task.subtasks || []).map((item, itemIndex) => (
      itemIndex === index ? { title: item.title, done: !item.done } : { title: item.title, done: Boolean(item.done) }
    ));
    setSavingSubtask(true);
    setError("");
    try {
      const { task: updated } = await apiRequest(`/tasks/${task.id}`, {
        method: "PATCH",
        body: JSON.stringify({ subtasks: nextSubtasks }),
      });
      setTask(updated);
      const { activity: items } = await apiRequest(`/tasks/${task.id}/activity`);
      setActivity(items);
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setSavingSubtask(false);
    }
  };

  const addComment = async (event) => {
    event.preventDefault();
    if (!commentBody.trim()) return;
    setPostingComment(true);
    setError("");
    try {
      const { comment } = await apiRequest(`/tasks/${taskId}/comments`, {
        method: "POST",
        body: JSON.stringify({ body: commentBody.trim() }),
      });
      setComments((current) => (
        current.some((item) => item.id === comment.id) ? current : [...current, comment]
      ));
      setCommentBody("");
      const { activity: items } = await apiRequest(`/tasks/${taskId}/activity`);
      setActivity(items);
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setPostingComment(false);
    }
  };

  return (
    <DashboardLayout title={task?.title || "Task details"} subtitle="Subtasks, discussion, and activity history.">
      <p className="mb-4 text-sm text-mist/50">
        <Link to="/dashboard" className="hover:text-mist">Dashboard</Link> / <span className="text-mist/80">{task?.title || "Task"}</span>
      </p>
      {error && <p role="alert" className="mb-4 rounded-xl bg-red-500/10 p-3 text-sm text-red-300">{error}</p>}
      {loading ? (
        <p className="py-12 text-center text-mist/50">Loading task...</p>
      ) : !task ? (
        <p className="py-12 text-center text-mist/50">Task not found.</p>
      ) : (
        <div className="grid gap-6 lg:grid-cols-3">
          <div className="space-y-6 lg:col-span-2">
            <section className={`${card} p-6`}>
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h2 className={`text-xl font-semibold ${heading}`}>{task.title}</h2>
                  <p className="mt-2 text-sm text-mist/70">{task.description}</p>
                </div>
                {canManageTask && (
                  <Link to={`/tasks/${task.id}/edit`} className={`${btn.base} ${btn.ghost}`}>Edit task</Link>
                )}
              </div>
              <dl className="mt-5 grid gap-3 text-sm sm:grid-cols-3">
                <div className="rounded-xl bg-mist/5 p-3">
                  <dt className="text-xs text-mist/50">Status</dt>
                  <dd className="mt-1 font-medium">{task.status}</dd>
                </div>
                <div className="rounded-xl bg-mist/5 p-3">
                  <dt className="text-xs text-mist/50">Priority</dt>
                  <dd className="mt-1 font-medium">{task.priority}</dd>
                </div>
                <div className="rounded-xl bg-mist/5 p-3">
                  <dt className="text-xs text-mist/50">Due date</dt>
                  <dd className="mt-1 font-medium">{formatDate(task.dueDate)}</dd>
                </div>
              </dl>
            </section>

            <section className={`${card} p-6`}>
              <h3 className={`mb-4 text-lg font-semibold ${heading}`}>Subtasks</h3>
              {!task.subtasks?.length ? (
                <p className="text-sm text-mist/50">No subtasks on this task.</p>
              ) : (
                <ul className="space-y-2">
                  {task.subtasks.map((subtask, index) => (
                    <li key={`${subtask.title}-${index}`} className="flex items-center gap-3 rounded-xl border border-mist/10 px-3 py-2 text-sm">
                      <input
                        type="checkbox"
                        checked={Boolean(subtask.done)}
                        disabled={!canManageTask || savingSubtask}
                        onChange={() => toggleSubtask(index)}
                        className="accent-violet-500"
                      />
                      <span className={subtask.done ? "text-mist/40 line-through" : ""}>{subtask.title}</span>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            <section className={`${card} p-6`}>
              <h3 className={`mb-4 text-lg font-semibold ${heading}`}>Comments</h3>
              {comments.length === 0 ? (
                <p className="mb-4 text-sm text-mist/50">No comments yet.</p>
              ) : (
                <ul className="mb-4 space-y-3">
                  {comments.map((comment) => (
                    <li key={comment.id} className="rounded-xl border border-mist/10 bg-ink-deep/60 p-3">
                      <div className="flex items-center justify-between text-xs text-mist/50">
                        <span className="font-medium text-mist/80">{comment.authorId?.name || "Teammate"}</span>
                        <time dateTime={comment.createdAt}>{new Date(comment.createdAt).toLocaleString()}</time>
                      </div>
                      <p className="mt-1 text-sm text-mist/90">{comment.body}</p>
                    </li>
                  ))}
                </ul>
              )}
              <form onSubmit={addComment} className="space-y-3">
                <textarea
                  value={commentBody}
                  onChange={(event) => setCommentBody(event.target.value)}
                  rows={3}
                  maxLength={1000}
                  placeholder="Write a comment..."
                  className={fieldClass}
                />
                <button type="submit" disabled={postingComment || !commentBody.trim()} className={`${btn.base} ${btn.primary} disabled:opacity-60`}>
                  {postingComment ? "Posting..." : "Add comment"}
                </button>
              </form>
            </section>
          </div>

          <section className={`${card} p-6`}>
            <h3 className={`mb-4 text-lg font-semibold ${heading}`}>Activity log</h3>
            {activity.length === 0 ? (
              <p className="text-sm text-mist/50">No activity recorded yet.</p>
            ) : (
              <ul className="space-y-3">
                {activity.map((entry) => (
                  <li key={entry.id} className="rounded-xl border border-mist/10 p-3 text-sm">
                    <p className="font-medium">{entry.actorId?.name || "System"} · {entry.type.replaceAll("_", " ")}</p>
                    <time dateTime={entry.createdAt} className="mt-1 block text-xs text-mist/40">
                      {new Date(entry.createdAt).toLocaleString()}
                    </time>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      )}
    </DashboardLayout>
  );
}

export default TaskDetails;
