import { useEffect, useState } from "react";
import { apiRequest } from "./api";
import { useRealtime } from "@/context/useRealtime";

const pad = (n) => String(n).padStart(2, "0");
const toStr = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

export const todayStr = () => toStr(new Date());
export const formatDate = (s) =>
  new Date(s + "T00:00:00").toLocaleDateString("en-IN", { day: "numeric", month: "short" });

export function useTasks(scope = "mine", params = {}) {
  const { socket, connectionVersion } = useRealtime();
  const { search = "", status = "", page = 1, limit = 50 } = params;
  const queryKey = `${scope}|${search}|${status}|${page}|${limit}`;
  const [result, setResult] = useState({
    queryKey: null,
    tasks: [],
    pagination: { page: 1, limit, total: 0, totalPages: 0 },
    error: "",
  });
  const loading = result.queryKey !== queryKey;
  const tasks = result.queryKey === queryKey ? result.tasks : [];
  const pagination = result.queryKey === queryKey
    ? result.pagination
    : { page, limit, total: 0, totalPages: 0 };
  const error = result.queryKey === queryKey ? result.error : "";

  useEffect(() => {
    let active = true;
    const query = new URLSearchParams({ scope, page: String(page), limit: String(limit) });
    if (search.trim()) query.set("search", search.trim());
    if (status && status !== "All") query.set("status", status);

    const fetchTasks = async () => {
      try {
        const data = await apiRequest(`/tasks?${query.toString()}`);
        if (active) {
          setResult({
            queryKey,
            tasks: data.tasks,
            pagination: data.pagination || { page, limit, total: data.tasks.length, totalPages: 1 },
            error: "",
          });
        }
      } catch (requestError) {
        if (active) {
          setResult({
            queryKey,
            tasks: [],
            pagination: { page, limit, total: 0, totalPages: 0 },
            error: requestError.message,
          });
        }
      }
    };
    const refresh = () => { fetchTasks(); };

    fetchTasks().then(() => {
      if (!active || !socket) return;
      socket.on("task:created", refresh);
      socket.on("task:updated", refresh);
      socket.on("task:deleted", refresh);
      if (socket.connected) refresh();
    });

    return () => {
      active = false;
      socket?.off("task:created", refresh);
      socket?.off("task:updated", refresh);
      socket?.off("task:deleted", refresh);
    };
  }, [queryKey, scope, search, status, page, limit, socket, connectionVersion]);

  const updateTaskStatus = async (id, nextStatus) => {
    const previousTask = tasks.find((task) => task.id === id);
    if (!previousTask) return;
    setResult((current) => current.queryKey !== queryKey ? current : {
      ...current,
      tasks: current.tasks.map((item) => item.id === id
        ? { ...item, status: nextStatus, done: nextStatus === "Completed" }
        : item),
      error: "",
    });
    try {
      const { task: updatedTask } = await apiRequest(`/tasks/${id}`, {
        method: "PATCH",
        body: JSON.stringify({ status: nextStatus }),
      });
      setResult((current) => current.queryKey !== queryKey ? current : {
        ...current,
        tasks: current.tasks.map((item) => item.id === id ? updatedTask : item),
      });
    } catch (requestError) {
      setResult((current) => current.queryKey !== queryKey ? current : {
        ...current,
        tasks: current.tasks.map((item) => item.id === id ? previousTask : item),
        error: requestError.message,
      });
    }
  };

  const deleteTask = async (id) => {
    try {
      await apiRequest(`/tasks/${id}`, { method: "DELETE" });
      setResult((current) => current.queryKey !== queryKey ? current : {
        ...current,
        tasks: current.tasks.filter((item) => item.id !== id),
      });
    } catch (requestError) {
      setResult((current) => current.queryKey !== queryKey ? current : { ...current, error: requestError.message });
    }
  };

  return { tasks, pagination, loading, error, updateTaskStatus, deleteTask };
}
