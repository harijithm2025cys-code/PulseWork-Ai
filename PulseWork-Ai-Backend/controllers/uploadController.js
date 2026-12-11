import fs from "fs/promises";
import path from "path";
import { Readable } from "node:stream";
import File from "../model/File.js";
import { uploadDir } from "../middleware/uploadMiddleware.js";
import { deleteCloudinaryAsset, fetchCloudinaryAsset, uploadToCloudinary } from "../services/cloudinaryStorage.js";
import { deleteDocumentVectors } from "../services/pineconeService.js";
import { personalTenantId } from "../services/tenantAccess.js";
import { logger } from "../config/logger.js";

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
      tenantId: personalTenantId(req.user.id),
    });
    logger.info({ event: "file_uploaded", fileId: String(file._id), mimetype: file.mimetype, size: file.size, userId: req.user.id }, "File uploaded");
    res.status(201).json({ file });
  } catch (error) {
    await deleteCloudinaryAsset(uploaded.public_id, uploaded.resource_type)
      .catch((cleanupError) => logger.error({ err: cleanupError, publicId: uploaded.public_id }, "Could not remove unreferenced Cloudinary upload"));
    throw error;
  }
}

// GET /api/uploads
export async function listFiles(req, res) {
  res.json({ files: await File.find({ uploadedBy: req.user.id }).sort({ createdAt: -1 }) });
}

// GET /api/uploads/:id/download
export async function downloadFile(req, res) {
  if (!/^[a-f\d]{24}$/i.test(req.params.id)) return res.status(404).json({ message: "File not found" });
  const file = await File.findOne({ _id: req.params.id, uploadedBy: req.user.id });
  if (!file) return res.status(404).json({ message: "File not found" });
  if (file.url) {
    const upstream = await fetchCloudinaryAsset(file.url);
    if (!upstream.ok || !upstream.body) {
      return res.status(502).json({ message: "The stored file is temporarily unavailable" });
    }
    res.setHeader("Content-Type", file.mimetype);
    res.setHeader("Cache-Control", "private, no-store");
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.attachment(file.originalName);
    return Readable.fromWeb(upstream.body).pipe(res);
  }

  const resolvedUploadDir = path.resolve(uploadDir);
  const filename = path.resolve(resolvedUploadDir, path.basename(file.filename));
  if (!filename.startsWith(`${resolvedUploadDir}${path.sep}`)) {
    return res.status(404).json({ message: "File not found" });
  }
  res.download(filename, file.originalName);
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
  if (file.chunkCount > 0) {
    await deleteDocumentVectors({ attachmentId: file._id, chunkCount: file.chunkCount })
      .catch((cleanupError) => logger.error({ err: cleanupError, fileId: String(file._id) }, "Could not remove Pinecone vectors for deleted file"));
  }
  logger.info({ event: "file_deleted", fileId: String(file._id), userId: req.user.id }, "File deleted");
  res.json({ message: "File deleted" });
}
