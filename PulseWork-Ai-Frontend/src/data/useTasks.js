import { useEffect, useState } from "react";
import { apiRequest } from "./api";

const pad = (n) => String(n).padStart(2, "0");
const toStr = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

export const todayStr = () => toStr(new Date());
export const formatDate = (s) =>
  new Date(s + "T00:00:00").toLocaleDateString("en-IN", { day: "numeric", month: "short" });

export function useTasks() {
  const [tasks, setTasks] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    apiRequest("/tasks")
      .then(({ tasks: savedTasks }) => {
        if (active) setTasks(savedTasks);
      })
      .catch((requestError) => {
        if (active) setError(requestError.message);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => { active = false; };
  }, []);

  const toggleTask = async (id) => {
    const task = tasks.find((item) => item.id === id);
    if (!task) return;
    setError("");
    try {
      const { task: updatedTask } = await apiRequest(`/tasks/${id}`, {
        method: "PATCH",
        body: JSON.stringify({ done: !task.done }),
      });
      setTasks((current) => current.map((item) => item.id === id ? updatedTask : item));
    } catch (requestError) {
      setError(requestError.message);
    }
  };

  const deleteTask = async (id) => {
    setError("");
    try {
      await apiRequest(`/tasks/${id}`, { method: "DELETE" });
      setTasks((current) => current.filter((item) => item.id !== id));
    } catch (requestError) {
      setError(requestError.message);
    }
  };

  return { tasks, loading, error, toggleTask, deleteTask };
}
