import fs from "fs/promises";
import path from "path";
import File from "../model/File.js";
import { uploadDir } from "../middleware/uploadMiddleware.js";
import { deleteCloudinaryAsset, uploadToCloudinary } from "../services/cloudinaryStorage.js";

// POST /api/uploads   (form-data, field name "file")
export async function uploadFile(req, res) {
  if (!req.file) return res.status(400).json({ message: "Choose a file to upload" });
  const uploaded = await uploadToCloudinary(req.file.buffer, { folder: "pulsework", resourceType: "auto" });

  try {
    const file = await File.create({
      originalName: req.file.originalname,
      filename: uploaded.public_id,
      mimetype: req.file.mimetype,
      size: uploaded.bytes,
      publicId: uploaded.public_id,
      resourceType: uploaded.resource_type,
      url: uploaded.secure_url,
      uploadedBy: req.user.id,
    });
    res.status(201).json({ file });
  } catch (error) {
    await deleteCloudinaryAsset(uploaded.public_id, uploaded.resource_type)
      .catch((cleanupError) => console.error("Could not remove unreferenced Cloudinary upload:", cleanupError.message));
    throw error;
  }
}

// GET /api/uploads
export async function listFiles(req, res) {
  res.json({ files: await File.find({ uploadedBy: req.user.id }).sort({ createdAt: -1 }) });
}

// GET /api/uploads/:id/download
export async function downloadFile(req, res) {
  const file = await File.findOne({ _id: req.params.id, uploadedBy: req.user.id });
  if (!file) return res.status(404).json({ message: "File not found" });
  if (file.url) return res.redirect(file.url);
  res.download(path.join(uploadDir, file.filename), file.originalName);
}

// DELETE /api/uploads/:id
export async function deleteFile(req, res) {
  const file = await File.findOne({ _id: req.params.id, uploadedBy: req.user.id });
  if (!file) return res.status(404).json({ message: "File not found" });
  if (file.publicId) {
    await deleteCloudinaryAsset(file.publicId, file.resourceType || "image");
  } else {
    await fs.unlink(path.join(uploadDir, file.filename)).catch((error) => {
      if (error.code !== "ENOENT") throw error;
    });
  }
  await file.deleteOne();
  res.json({ message: "File deleted" });
}
