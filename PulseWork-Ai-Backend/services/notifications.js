import Notification from "../model/Notification.js";
import { randomUUID } from "node:crypto";

export function createNotification({ userId, taskId, type, message, eventKey, session }) {
  if (!userId || !taskId) throw new TypeError("Notification recipients and task are required");
  const key = eventKey || randomUUID();
  return Notification.updateOne(
    { userId, taskId, type, eventKey: key },
    { $setOnInsert: { userId, taskId, type, eventKey: key, message } },
    { upsert: true, ...(session && { session }) }
  );
}
