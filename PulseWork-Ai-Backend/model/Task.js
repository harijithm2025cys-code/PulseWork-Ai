import mongoose from "mongoose";

const taskSchema = new mongoose.Schema(
  {
    title: { type: String, required: true, trim: true, minlength: 3, maxlength: 120 },
    description: { type: String, required: true, trim: true, minlength: 10, maxlength: 1000 },
    assignedTo: { type: mongoose.Schema.Types.ObjectId, ref: "Employee", default: null, index: true },
    legacyAssignedTo: { type: String, trim: true },
    teamId: { type: mongoose.Schema.Types.ObjectId, ref: "Team", required: true, index: true },
    priority: { type: String, enum: ["Low", "Medium", "High"], default: "Medium" },
    dueDate: { type: String, required: true, match: /^\d{4}-\d{2}-\d{2}$/ }, // "YYYY-MM-DD"
    imageUrl: { type: String },
    imagePublicId: { type: String },
    imageResourceType: { type: String },
    done: { type: Boolean, default: undefined },
    status: {
      type: String,
      enum: ["Pending", "In Progress", "Completed"],
      default: function () { return this.done ? "Completed" : "Pending"; },
      index: true,
    },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, index: true },
  },
  { timestamps: true }
);

taskSchema.set("toJSON", {
  transform: (_doc, ret) => {
    ret.id = ret._id;
    if (ret.imageUrl) ret.imageUrl = `/tasks/${ret._id}/image`;
    ret.done = ret.status === "Completed" || (!ret.status && ret.done === true);
    delete ret._id;
    delete ret.__v;
    delete ret.legacyAssignedTo;
    delete ret.imagePublicId;
    delete ret.imageResourceType;
    return ret;
  },
});

export default mongoose.model("Task", taskSchema);
