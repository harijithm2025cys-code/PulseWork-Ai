import Task from "../model/Task.js";
import { deleteCloudinaryAsset, uploadToCloudinary } from "../services/cloudinaryStorage.js";

// Every query includes createdBy, so users only ever see their own tasks.

// GET /api/tasks
export async function listTasks(req, res) {
  const tasks = await Task.find({ createdBy: req.user.id }).sort({ createdAt: -1 });
  res.json({ tasks });
}

// POST /api/tasks
export async function createTask(req, res) {
  const uploaded = req.file
    ? await uploadToCloudinary(req.file.buffer, { folder: "pulsework/tasks", resourceType: "image" })
    : null;

  try {
    const task = await Task.create({
      ...req.body,
      ...(uploaded && {
        imageUrl: uploaded.secure_url,
        imagePublicId: uploaded.public_id,
        imageResourceType: uploaded.resource_type,
      }),
      createdBy: req.user.id,
    });
    res.status(201).json({ task });
  } catch (error) {
    if (uploaded) {
      await deleteCloudinaryAsset(uploaded.public_id, uploaded.resource_type)
        .catch((cleanupError) => console.error("Could not remove unreferenced task image:", cleanupError.message));
    }
    throw error;
  }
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
  const task = await Task.findOne({ _id: req.params.id, createdBy: req.user.id });
  if (!task) return res.status(404).json({ message: "Task not found" });
  if (task.imagePublicId) {
    await deleteCloudinaryAsset(task.imagePublicId, task.imageResourceType || "image");
  }
  await task.deleteOne();
  res.json({ message: "Task deleted" });
}
