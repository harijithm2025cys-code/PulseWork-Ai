import mongoose from "mongoose";
import { dateKeyInTimeZone, DEFAULT_TIME_ZONE } from "../services/dateTime.js";

const taskSchema = new mongoose.Schema(
  {
    title: { type: String, required: true, trim: true, minlength: 3, maxlength: 120 },
    description: { type: String, required: true, trim: true, minlength: 10, maxlength: 1000 },
    assignedTo: { type: mongoose.Schema.Types.ObjectId, ref: "Employee", default: null, index: true },
    legacyAssignedTo: { type: String, trim: true },
    teamId: { type: mongoose.Schema.Types.ObjectId, ref: "Team", required: true, index: true },
    projectId: { type: mongoose.Schema.Types.ObjectId, ref: "Project", default: null, index: true },
    subtasks: [{
      title: { type: String, required: true, trim: true, minlength: 1, maxlength: 200 },
      done: { type: Boolean, default: false },
    }],
    priority: { type: String, enum: ["Low", "Medium", "High"], default: "Medium" },
    dueDate: { type: Date, required: true, index: true },
    dueTimezone: { type: String, default: DEFAULT_TIME_ZONE, maxlength: 100 },
    assignmentVersion: { type: Number, default: 0, select: false },
    imageUrl: { type: String },
    imagePublicId: { type: String },
    imageResourceType: { type: String },
    done: { type: Boolean, default: undefined },
    status: {
      type: String,
      enum: ["Pending", "In Progress", "Review", "Completed"],
      default: function () { return this.done ? "Completed" : "Pending"; },
      index: true,
    },
    startedAt: { type: Date, default: null },
    completedAt: { type: Date, default: null },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, index: true },
  },
  { timestamps: true }
);

taskSchema.set("toJSON", {
  transform: (_doc, ret) => {
    ret.id = ret._id;
    if (ret.imageUrl) ret.imageUrl = `/tasks/${ret._id}/image`;
    if (ret.dueDate instanceof Date && Number.isFinite(ret.dueDate.getTime())) {
      ret.dueDate = dateKeyInTimeZone(ret.dueDate, ret.dueTimezone || DEFAULT_TIME_ZONE);
    }
    ret.done = ret.status === "Completed" || (!ret.status && ret.done === true);
    delete ret._id;
    delete ret.__v;
    delete ret.legacyAssignedTo;
    delete ret.dueTimezone;
    delete ret.assignmentVersion;
    delete ret.imagePublicId;
    delete ret.imageResourceType;
    return ret;
  },
});

taskSchema.index({ teamId: 1, status: 1, dueDate: 1 });
taskSchema.index({ assignedTo: 1, status: 1, dueDate: 1 });
taskSchema.index({ projectId: 1, status: 1, dueDate: 1 });

export default mongoose.model("Task", taskSchema);
