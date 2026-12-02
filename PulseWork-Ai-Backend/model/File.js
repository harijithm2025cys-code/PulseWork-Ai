import mongoose from "mongoose";

// Information about each uploaded file (the file itself is saved in /uploads)
const fileSchema = new mongoose.Schema(
  {
    originalName: { type: String, required: true },
    filename: { type: String, required: true, unique: true },
    mimetype: { type: String, required: true },
    size: { type: Number, required: true },
    publicId: { type: String },
    resourceType: { type: String },
    url: { type: String },
    uploadedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, index: true },
  },
  { timestamps: true }
);

fileSchema.set("toJSON", {
  transform: (_doc, ret) => { ret.id = ret._id; delete ret._id; delete ret.__v; delete ret.filename; return ret; },
});

export default mongoose.model("File", fileSchema);
