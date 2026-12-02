import Task from "../model/Task.js";

// Every query includes createdBy, so users only ever see their own tasks.

// GET /api/tasks
export async function listTasks(req, res) {
  const tasks = await Task.find({ createdBy: req.user.id }).sort({ createdAt: -1 });
  res.json({ tasks });
}

// POST /api/tasks
export async function createTask(req, res) {
  const task = await Task.create({ ...req.body, createdBy: req.user.id });
  res.status(201).json({ task });
}

// PATCH /api/tasks/:id   (edit fields or tick as done)
export async function updateTask(req, res) {
  const task = await Task.findOneAndUpdate({ _id: req.params.id, createdBy: req.user.id }, req.body, {
    returnDocument: "after",
    runValidators: true,
  });
  if (!task) return res.status(404).json({ message: "Task not found" });
  res.json({ task });
}

// DELETE /api/tasks/:id
export async function deleteTask(req, res) {
  const task = await Task.findOneAndDelete({ _id: req.params.id, createdBy: req.user.id });
  if (!task) return res.status(404).json({ message: "Task not found" });
  res.json({ message: "Task deleted" });
}
