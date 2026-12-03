import { Link, useNavigate, useParams } from "react-router-dom";
import { motion } from "framer-motion";
import { useForm, useWatch } from "react-hook-form";
import { useEffect, useState } from "react";
import { z } from "zod";
import { zodResolver } from "@hookform/resolvers/zod";
import { ClipboardList, CalendarDays, Sparkles } from "lucide-react";
import Logo from "@/components/Logo";
import ProfilePhoto from "@/components/ProfilePhoto";
import { apiRequest } from "@/data/api";
import FormField from "@/components/FormField";
import IconInput from "@/components/IconInput";
import { btn, card, fieldClass, heading } from "@/theme";

// Colour of each priority when selected
const priorityStyle = {
  Low: "peer-checked:border-teal-400 peer-checked:bg-teal-500/20",
  Medium: "peer-checked:border-amber-400 peer-checked:bg-amber-500/20",
  High: "peer-checked:border-red-400 peer-checked:bg-red-500/20",
};

const schema = z.object({
  title: z.string().min(3, { error: "Title must be at least 3 characters" }),
  description: z.string().min(10, { error: "Describe the task in at least 10 characters" }),
  assignedTo: z.string().min(1, { error: "Choose an employee" }),
  priority: z.enum(["Low", "Medium", "High"], { error: "Choose a priority" }),
  dueDate: z
    .string()
    .min(1, { error: "Pick a due date" })
    .refine((v) => new Date(v + "T00:00:00") >= new Date(new Date().setHours(0, 0, 0, 0)), {
      error: "Due date can't be in the past",
    }),
});

function TaskForm() {
  const navigate = useNavigate();
  const { taskId } = useParams();
  const [apiError, setApiError] = useState("");
  const [saving, setSaving] = useState(false);
  const [loadingTask, setLoadingTask] = useState(Boolean(taskId));
  const [generatingDescription, setGeneratingDescription] = useState(false);
  const [aiError, setAiError] = useState("");
  const [selectedImage, setSelectedImage] = useState(null);
  const [imageError, setImageError] = useState("");
  const [imagePreview, setImagePreview] = useState("");
  const [employees, setEmployees] = useState([]);
  const [employeesLoading, setEmployeesLoading] = useState(true);
  const { register, handleSubmit, control, getValues, setValue, formState: { errors } } = useForm({
    resolver: zodResolver(schema),
    defaultValues: { assignedTo: "", priority: "Medium" },
  });
  const taskTitle = useWatch({ control, name: "title" });

  useEffect(() => {
    let active = true;
    apiRequest("/employees?status=active&assignable=true")
      .then(({ employees: results }) => {
        if (active) setEmployees(results);
      })
      .catch((error) => {
        if (active) setApiError(error.message);
      })
      .finally(() => {
        if (active) setEmployeesLoading(false);
      });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (!taskId) return undefined;
    let active = true;
    apiRequest(`/tasks/${taskId}`)
      .then(({ task }) => {
        if (!active) return;
        for (const field of ["title", "description", "priority", "dueDate"]) {
          setValue(field, task[field] || "");
        }
        setValue("assignedTo", task.assignedTo?.id || "");
      })
      .catch((error) => {
        if (active) setApiError(error.message);
      })
      .finally(() => {
        if (active) setLoadingTask(false);
      });
    return () => { active = false; };
  }, [taskId, setValue]);

  useEffect(() => () => {
    if (imagePreview) URL.revokeObjectURL(imagePreview);
  }, [imagePreview]);

  const onSubmit = async (data) => {
    setApiError("");
    setSaving(true);
    try {
      if (taskId) {
        await apiRequest(`/tasks/${taskId}`, {
          method: "PATCH",
          body: JSON.stringify(data),
        });
        navigate("/dashboard");
        return;
      }
      const body = new FormData();
      Object.entries(data).forEach(([key, value]) => body.append(key, value));
      if (selectedImage) body.append("image", selectedImage);
      await apiRequest("/tasks", { method: "POST", body });
      navigate("/dashboard");
    } catch (error) {
      setApiError(error.message);
    } finally {
      setSaving(false);
    }
  };

  const generateDescription = async () => {
    setAiError("");
    setGeneratingDescription(true);
    try {
      const { description } = await apiRequest("/ai/task-description", {
        method: "POST",
        body: JSON.stringify({
          title: getValues("title"),
          context: getValues("description") || "",
        }),
      });
      setValue("description", description, { shouldDirty: true, shouldValidate: true });
    } catch (error) {
      setAiError(error.message);
    } finally {
      setGeneratingDescription(false);
    }
  };

  return (
    <div className="min-h-screen bg-ink text-mist">
      {/* Top bar */}
      <header className="flex items-center justify-between border-b border-mist/10 px-6 py-4">
        <Logo />
        <ProfilePhoto />
      </header>

      <main className="relative mx-auto max-w-2xl px-6 py-10">
        <div className="pointer-events-none absolute left-1/2 top-0 h-72 w-72 -translate-x-1/2 rounded-full bg-mist/10 blur-3xl" />
        <p className="relative mb-4 text-sm text-mist/50"><Link to="/dashboard" className="hover:text-mist">Dashboard</Link> / <span className="text-mist/80">{taskId ? "Edit task" : "New task"}</span></p>

        <motion.section
          initial={{ opacity: 0, y: 24 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.5 }}
          className={`${card} relative p-8 shadow-2xl shadow-black/20`}
        >
          <h1 className={`text-2xl font-bold text-mist ${heading}`}>{taskId ? "Edit Task" : "Create New Task"}</h1>
          <p className="mb-6 mt-1 text-mist/60">{taskId ? "Update the task details and assignment." : "Fill in the details and assign it to a teammate."}</p>

          {loadingTask ? <p className="py-8 text-center text-mist/60">Loading task...</p> : <form onSubmit={handleSubmit(onSubmit)} noValidate className="space-y-1">

            <FormField label="Task title" htmlFor="title" error={errors.title?.message}>
              <IconInput id="title" icon={ClipboardList} placeholder="e.g. Design the dashboard"
                error={!!errors.title} {...register("title")} />
            </FormField>

            <FormField label="Description" htmlFor="description" error={errors.description?.message}>
              <div className="space-y-2">
                <textarea id="description" rows={3} placeholder="What needs to be done?"
                  className={fieldClass} {...register("description")} />
                <div className="flex flex-wrap items-center justify-between gap-2">
                  {!taskId && <button type="button" onClick={generateDescription}
                    disabled={generatingDescription || (taskTitle?.trim().length ?? 0) < 3}
                    className="inline-flex items-center gap-2 text-sm font-semibold text-mist hover:underline disabled:cursor-not-allowed disabled:opacity-50">
                    <Sparkles size={15} />
                    {generatingDescription ? "Generating..." : "Draft with Gemini"}
                  </button>}
                  <span className="text-xs text-mist/50">Title and notes are sent to Gemini.</span>
                </div>
                {aiError && <p role="alert" className="text-sm text-red-300">{aiError}</p>}
              </div>
            </FormField>

            {!taskId && <div className="py-2">
              <label htmlFor="task-image" className="mb-2 block text-sm font-medium text-mist/80">Task image (optional)</label>
              <input
                id="task-image"
                type="file"
                accept="image/png,image/jpeg,image/webp"
                onChange={(event) => {
                  const image = event.target.files?.[0] || null;
                  setImageError("");
                  if (imagePreview) URL.revokeObjectURL(imagePreview);
                  if (image && !["image/png", "image/jpeg", "image/webp"].includes(image.type)) {
                    setImageError("Choose a PNG, JPG or WEBP image.");
                    setSelectedImage(null);
                    setImagePreview("");
                    event.target.value = "";
                    return;
                  }
                  if (image && image.size > 5 * 1024 * 1024) {
                    setImageError("Task images must be 5 MB or smaller.");
                    setSelectedImage(null);
                    setImagePreview("");
                    event.target.value = "";
                    return;
                  }
                  setSelectedImage(image);
                  setImagePreview(image ? URL.createObjectURL(image) : "");
                }}
                className="block w-full text-sm text-mist/70 file:mr-3 file:rounded-lg file:border-0 file:bg-mist/10 file:px-3 file:py-2 file:text-mist"
              />
              {imageError && <p role="alert" className="mt-2 text-sm text-red-300">{imageError}</p>}
              {imagePreview && <img src={imagePreview} alt="Selected task attachment preview" className="mt-3 max-h-48 rounded-xl object-contain" />}
            </div>}

            <FormField label="Assigned employee" htmlFor="assignedTo" error={errors.assignedTo?.message}>
              <select id="assignedTo" className={`${fieldClass} ${errors.assignedTo ? "border-red-400" : ""}`} {...register("assignedTo")} disabled={employeesLoading}>
                <option value="">{employeesLoading ? "Loading employees..." : "Choose an employee"}</option>
                {employees.map((employee) => (
                  <option key={employee.id} value={employee.id}>
                    {employee.name} · {employee.department} · {employee.designation || employee.role}
                  </option>
                ))}
              </select>
              {!employeesLoading && employees.length === 0 && <p className="mt-2 text-sm text-mist/50">No active employees are available. Ask an admin to add an employee.</p>}
            </FormField>

            <div className="grid gap-x-4 sm:grid-cols-2">
              {/* Priority: 3 radio buttons styled as a segmented selector */}
              <FormField label="Priority" error={errors.priority?.message}>
                <div className="flex gap-2">
                  {Object.keys(priorityStyle).map((p) => (
                    <label key={p} className="flex-1 cursor-pointer">
                      <input type="radio" value={p} className="peer sr-only" {...register("priority")} />
                      <span className={`block rounded-xl border border-mist/10 py-3 text-center text-sm text-mist/60 transition peer-checked:text-mist peer-focus-visible:ring-4 peer-focus-visible:ring-mist/40 ${priorityStyle[p]}`}>
                        {p}
                      </span>
                    </label>
                  ))}
                </div>
              </FormField>

              <FormField label="Due date" htmlFor="dueDate" error={errors.dueDate?.message}>
                <div className="relative">
                  <CalendarDays size={18} className="pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2 text-mist/50" />
                  <input id="dueDate" type="date" className={fieldClass} {...register("dueDate")} />
                </div>
              </FormField>
            </div>

            <div className="space-y-2 pt-2">
              {apiError && <p role="alert" className="rounded-xl bg-red-500/10 p-3 text-sm text-red-300">{apiError}</p>}
              <button type="submit" disabled={saving || employeesLoading} className={`${btn.base} ${btn.primary} w-full disabled:cursor-wait disabled:opacity-60`}>
                {saving ? "Saving..." : taskId ? "Save Task" : "Create Task"}
              </button>
              <Link to="/dashboard" className={`${btn.base} ${btn.ghost} w-full`}>Cancel</Link>
            </div>
          </form>}
        </motion.section>
      </main>
    </div>
  );
}
export default TaskForm;
