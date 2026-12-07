import mongoose from "mongoose";

const aiUsageLogSchema = new mongoose.Schema(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, index: true },
    operation: { type: String, required: true },
    statusCode: { type: Number, required: true },
  },
  { timestamps: true }
);

aiUsageLogSchema.index({ createdAt: 1 }, { expireAfterSeconds: 60 * 60 * 24 * 90 });

export default mongoose.model("AIUsageLog", aiUsageLogSchema);
