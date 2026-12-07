import mongoose from "mongoose";
import Notification from "../model/Notification.js";

export async function listNotifications(req, res) {
  const notifications = await Notification.find({ userId: req.user.id })
    .sort({ createdAt: -1 })
    .limit(50);
  res.json({ notifications });
}

export async function markNotificationRead(req, res) {
  if (!mongoose.isValidObjectId(req.params.id)) {
    return res.status(404).json({ message: "Notification not found" });
  }
  const notification = await Notification.findOneAndUpdate(
    { _id: req.params.id, userId: req.user.id },
    { $set: { readAt: new Date() } },
    { returnDocument: "after" }
  );
  if (!notification) return res.status(404).json({ message: "Notification not found" });
  res.json({ notification });
}
