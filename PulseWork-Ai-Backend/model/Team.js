import mongoose from "mongoose";
import { DEFAULT_TIME_ZONE, isValidTimeZone } from "../services/dateTime.js";

const teamSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 100 },
    timeZone: {
      type: String,
      default: DEFAULT_TIME_ZONE,
      maxlength: 100,
      validate: { validator: isValidTimeZone, message: "Choose a valid IANA timezone" },
    },
    reviewEnabled: { type: Boolean, default: false },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, index: true },
    members: [{ type: mongoose.Schema.Types.ObjectId, ref: "User" }],
    memberRoles: [{
      userId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
      role: { type: String, enum: ["owner", "manager", "member"], required: true },
    }],
  },
  { timestamps: true }
);

teamSchema.index({ members: 1 });
teamSchema.index({ "memberRoles.userId": 1 });
teamSchema.set("toJSON", {
  transform: (_doc, ret) => {
    ret.id = ret._id;
    delete ret._id;
    delete ret.__v;
    return ret;
  },
});

export default mongoose.model("Team", teamSchema);
