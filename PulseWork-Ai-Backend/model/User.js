import mongoose from "mongoose";
import { DEFAULT_TIME_ZONE, isValidTimeZone } from "../services/dateTime.js";

const userSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, minlength: 2, maxlength: 80 },
    email: { type: String, required: true, unique: true, lowercase: true, trim: true },
    password: { type: String, required: true, select: false }, // never returned unless asked
    role: { type: String, enum: ["user", "admin"], default: "user" },
    isActive: { type: Boolean, default: true },
    emailVerified: { type: Boolean, default: true },
    tokenVersion: { type: Number, default: 0 },
    avatarUrl: { type: String },
    avatarPublicId: { type: String },
    avatarResourceType: { type: String },
    timeZone: {
      type: String,
      default: DEFAULT_TIME_ZONE,
      maxlength: 100,
      validate: { validator: isValidTimeZone, message: "Choose a valid IANA timezone" },
    },
  },
  { timestamps: true }
);

// Send "id" instead of "_id" and hide internal fields
userSchema.set("toJSON", {
  transform: (_doc, ret) => {
    ret.id = ret._id;
    delete ret._id;
    delete ret.__v;
    delete ret.password;
    delete ret.avatarPublicId;
    delete ret.avatarResourceType;
    return ret;
  },
});

export default mongoose.model("User", userSchema);
