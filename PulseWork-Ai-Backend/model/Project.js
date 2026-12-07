import mongoose from "mongoose";
import { dateKeyInTimeZone, DEFAULT_TIME_ZONE } from "../services/dateTime.js";

const projectSchema = new mongoose.Schema(
  {
    title: { type: String, required: true, trim: true, minlength: 3, maxlength: 120 },
    teamId: { type: mongoose.Schema.Types.ObjectId, ref: "Team", required: true, index: true },
    targetDate: { type: Date, default: null },
    timeZone: { type: String, default: DEFAULT_TIME_ZONE, maxlength: 100 },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, index: true },
    status: { type: String, enum: ["Planned", "Active", "Completed", "Archived"], default: "Planned", index: true },
  },
  { timestamps: true }
);

projectSchema.index({ teamId: 1, status: 1, targetDate: 1 });
projectSchema.set("toJSON", {
  transform: (_doc, ret) => {
    ret.id = ret._id;
    if (ret.targetDate instanceof Date && Number.isFinite(ret.targetDate.getTime())) {
      ret.targetDate = dateKeyInTimeZone(ret.targetDate, ret.timeZone || DEFAULT_TIME_ZONE);
    }
    delete ret._id;
    delete ret.__v;
    delete ret.timeZone;
    return ret;
  },
});

export default mongoose.model("Project", projectSchema);
