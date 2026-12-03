import mongoose from "mongoose";

const userSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, minlength: 2, maxlength: 80 },
    email: { type: String, required: true, unique: true, lowercase: true, trim: true },
    password: { type: String, required: true, select: false }, // never returned unless asked
    role: { type: String, enum: ["user", "admin"], default: "user" },
    isActive: { type: Boolean, default: true },
    avatarUrl: { type: String },
    avatarPublicId: { type: String },
    avatarResourceType: { type: String },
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
