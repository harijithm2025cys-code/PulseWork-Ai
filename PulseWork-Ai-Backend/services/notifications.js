import Notification from "../model/Notification.js";

export function createNotification({ userId, taskId, type, message }) {
  if (!userId || !taskId) return Promise.resolve();
  return Notification.updateOne(
    { userId, taskId, type },
    { $setOnInsert: { userId, taskId, type }, $set: { message } },
    { upsert: true }
  );
}
