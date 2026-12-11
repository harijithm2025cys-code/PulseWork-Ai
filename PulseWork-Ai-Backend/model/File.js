import mongoose from "mongoose";

// Metadata for uploaded documents, Cloudinary assets, and Pinecone vector chunks.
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
    tenantId: { type: String, required: true, index: true },
    teamId: { type: mongoose.Schema.Types.ObjectId, ref: "Team", default: null, index: true },
    chunkCount: { type: Number, default: 0 },
    vectorDimension: { type: Number, default: 0 },
    indexedAt: { type: Date, default: null },
  },
  { timestamps: true }
);

fileSchema.index({ tenantId: 1, createdAt: -1 });

fileSchema.set("toJSON", {
  transform: (_doc, ret) => {
    ret.id = ret._id;
    delete ret._id;
    delete ret.__v;
    delete ret.filename;
    delete ret.url;
    delete ret.publicId;
    delete ret.resourceType;
    return ret;
  },
});

export default mongoose.model("File", fileSchema);
