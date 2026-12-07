import mongoose from "mongoose";

const notificationSchema = new mongoose.Schema(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, index: true },
    taskId: { type: mongoose.Schema.Types.ObjectId, ref: "Task", default: null, index: true },
    type: {
      type: String,
      enum: [
        "task_assigned",
        "task_unassigned",
        "task_started",
        "task_review_requested",
        "task_completed",
        "task_reopened",
        "deadline_approaching",
        "task_overdue",
        "overdue_escalation",
        "daily_digest",
        "comment_mention",
      ],
      required: true,
    },
    eventKey: { type: String, required: true, maxlength: 160 },
    message: { type: String, required: true, maxlength: 300 },
    readAt: { type: Date, default: null },
  },
  { timestamps: true }
);

notificationSchema.index(
  { userId: 1, taskId: 1, type: 1, eventKey: 1 },
  { unique: true, name: "notification_event_dedupe" }
);
notificationSchema.index({ userId: 1, readAt: 1, createdAt: -1 }, { name: "notification_user_unread" });
notificationSchema.index({ createdAt: 1 }, { expireAfterSeconds: 90 * 24 * 60 * 60, name: "notification_retention_90d" });
notificationSchema.set("toJSON", {
  transform: (_doc, ret) => {
    ret.id = ret._id;
    delete ret._id;
    delete ret.__v;
    return ret;
  },
});

export default mongoose.model("Notification", notificationSchema);
