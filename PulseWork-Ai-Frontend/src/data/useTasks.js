import { useEffect, useState } from "react";
import { apiRequest } from "./api";
import { useRealtime } from "@/context/useRealtime";

const pad = (n) => String(n).padStart(2, "0");
const toStr = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

export const todayStr = () => toStr(new Date());
export const formatDate = (s) =>
  new Date(s + "T00:00:00").toLocaleDateString("en-IN", { day: "numeric", month: "short" });

export function useTasks(scope = "mine") {
  const { socket, connectionVersion } = useRealtime();
  const [result, setResult] = useState({ scope: null, tasks: [], error: "" });
  const loading = result.scope !== scope;
  const tasks = result.scope === scope ? result.tasks : [];
  const error = result.scope === scope ? result.error : "";

  useEffect(() => {
    let active = true;
    const fetchTasks = async () => {
      try {
        const { tasks: savedTasks } = await apiRequest(`/tasks?scope=${encodeURIComponent(scope)}`);
        if (active) setResult({ scope, tasks: savedTasks, error: "" });
      } catch (requestError) {
        if (active) setResult({ scope, tasks: [], error: requestError.message });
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
  }, [scope, socket, connectionVersion]);

  const updateTaskStatus = async (id, status) => {
    const previousTask = tasks.find((task) => task.id === id);
    if (!previousTask) return;
    setResult((current) => current.scope !== scope ? current : {
      ...current,
      tasks: current.tasks.map((item) => item.id === id
        ? { ...item, status, done: status === "Completed" }
        : item),
      error: "",
    });
    try {
      const { task: updatedTask } = await apiRequest(`/tasks/${id}`, {
        method: "PATCH",
        body: JSON.stringify({ status }),
      });
      setResult((current) => current.scope !== scope ? current : {
        ...current,
        tasks: current.tasks.map((item) => item.id === id ? updatedTask : item),
      });
    } catch (requestError) {
      setResult((current) => current.scope !== scope ? current : {
        ...current,
        tasks: current.tasks.map((item) => item.id === id ? previousTask : item),
        error: requestError.message,
      });
    }
  };

  const deleteTask = async (id) => {
    try {
      await apiRequest(`/tasks/${id}`, { method: "DELETE" });
      setResult((current) => current.scope !== scope ? current : {
        ...current,
        tasks: current.tasks.filter((item) => item.id !== id),
      });
    } catch (requestError) {
      setResult((current) => current.scope !== scope ? current : { ...current, error: requestError.message });
    }
  };

  return { tasks, loading, error, updateTaskStatus, deleteTask };
}
