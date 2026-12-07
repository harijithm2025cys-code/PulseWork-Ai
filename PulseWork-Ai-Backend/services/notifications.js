import Notification from "../model/Notification.js";
import { randomUUID } from "node:crypto";
import { emitNotificationEvent } from "./realtime.js";

export function createNotification({ userId, taskId, type, message, eventKey, session }) {
  if (!userId) throw new TypeError("Notification recipient is required");
  const key = eventKey || randomUUID();
  return Notification.updateOne(
    { userId, taskId: taskId || null, type, eventKey: key },
    { $setOnInsert: { userId, taskId: taskId || null, type, eventKey: key, message } },
    { upsert: true, ...(session && { session }) }
  ).then((result) => {
    if (!session && result.upsertedCount) {
      emitNotificationEvent(userId, {
        id: key,
        userId: String(userId),
        taskId: taskId ? String(taskId) : null,
        type,
        eventKey: key,
        message,
        readAt: null,
        createdAt: new Date().toISOString(),
      });
    }
    return result;
  });
}
