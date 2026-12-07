import mongoose from "mongoose";

const aiDailyUsageSchema = new mongoose.Schema(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    day: { type: String, required: true },
    count: { type: Number, default: 0, min: 0 },
  },
  { timestamps: true }
);

aiDailyUsageSchema.index({ userId: 1, day: 1 }, { unique: true });
aiDailyUsageSchema.index({ updatedAt: 1 }, { expireAfterSeconds: 60 * 60 * 24 * 90 });

export default mongoose.model("AIDailyUsage", aiDailyUsageSchema);
