import mongoose from "mongoose";

const employeeSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, minlength: 2, maxlength: 80 },
    email: { type: String, required: true, unique: true, lowercase: true, trim: true },
    role: { type: String, trim: true, default: "Member", maxlength: 60 },
    department: { type: String, trim: true, default: "General", maxlength: 60 },
  },
  { timestamps: true }
);

employeeSchema.set("toJSON", {
  transform: (_doc, ret) => { ret.id = ret._id; delete ret._id; delete ret.__v; return ret; },
});

export default mongoose.model("Employee", employeeSchema);
