import fs from "fs/promises";
import path from "path";
import { Readable } from "node:stream";
import File from "../model/File.js";
import { uploadDir } from "../middleware/uploadMiddleware.js";
import { deleteCloudinaryAsset, fetchCloudinaryAsset, uploadToCloudinary } from "../services/cloudinaryStorage.js";
import { extractPDFText } from "../services/pdfExtractor.js";
import { splitIntoChunks } from "../services/textChunkService.js";
import { generateEmbeddings } from "../services/embeddingService.js";
import { deleteDocumentVectors, storeChunks } from "../services/pineconeService.js";
import { getAuthorizedTenantIds, resolveUploadTenant } from "../services/tenantAccess.js";
import { isPineconeConfigured } from "../config/pinecone.js";
import { logger } from "../config/logger.js";

// POST /api/files/upload
export async function uploadAndIndexDocument(req, res) {
  if (!req.file) return res.status(400).json({ message: "Choose a PDF file to upload" });
  if (req.file.mimetype !== "application/pdf") {
    return res.status(400).json({ message: "Only PDF documents are supported for RAG indexing" });
  }
  if (!isPineconeConfigured()) {
    return res.status(503).json({ message: "Pinecone vector database is not configured" });
  }

  const requestedTeamId = req.body?.teamId ? String(req.body.teamId).trim() : "";
  if (requestedTeamId && !/^[a-f\d]{24}$/i.test(requestedTeamId)) {
    return res.status(400).json({ message: "Invalid team identifier" });
  }
  const { tenantId, teamId } = await resolveUploadTenant(req.user.id, requestedTeamId || null);

  let extractedText;
  try {
    extractedText = await extractPDFText(req.file.buffer);
  } catch {
    return res.status(400).json({ message: "Could not read the PDF. Upload a valid, text-based PDF." });
  }
  const chunks = splitIntoChunks(extractedText);
  if (!chunks.length) {
    return res.status(400).json({ message: "No readable text found in PDF" });
  }

  const embeddings = await generateEmbeddings(chunks);
  if (embeddings.length !== chunks.length) {
    throw Object.assign(new Error("Embedding count does not match chunk count"), { status: 502 });
  }
  const vectorDimension = embeddings[0]?.length || 0;

  const uploaded = await uploadToCloudinary(req.file.buffer, { folder: "pulsework/files", resourceType: "raw" });
  let fileRecord = null;
  try {
    fileRecord = await File.create({
      originalName: req.file.originalname,
      filename: uploaded.public_id,
      mimetype: req.file.mimetype,
      size: uploaded.bytes || req.file.size,
      publicId: uploaded.public_id,
      resourceType: uploaded.resource_type || "raw",
      url: uploaded.secure_url,
      uploadedBy: req.user.id,
      tenantId,
      teamId,
      chunkCount: chunks.length,
      vectorDimension,
      indexedAt: new Date(),
    });

    await storeChunks({
      chunks,
      embeddings,
      attachmentId: fileRecord._id,
      tenantId,
      filename: req.file.originalname,
    });
  } catch (error) {
    if (fileRecord?._id) {
      await File.deleteOne({ _id: fileRecord._id }).catch((cleanupError) => {
        logger.error({ err: cleanupError, fileId: String(fileRecord._id) }, "Could not rollback failed document record");
      });
    }
    await deleteCloudinaryAsset(uploaded.public_id, uploaded.resource_type || "raw")
      .catch((cleanupError) => logger.error({ err: cleanupError, publicId: uploaded.public_id }, "Could not remove unreferenced Cloudinary PDF"));
    throw error;
  }

  logger.info(
    {
      event: "document_indexed",
      fileId: String(fileRecord._id),
      tenantId,
      chunks: chunks.length,
      userId: req.user.id,
    },
    "PDF uploaded and indexed"
  );

  return res.status(201).json({
    message: "File uploaded and indexed successfully",
    file: fileRecord,
    indexing: {
      totalChunks: chunks.length,
      totalEmbeddings: embeddings.length,
      vectorDimension,
      tenantId,
    },
  });
}

// GET /api/files
export async function listTenantFiles(req, res) {
  const authorizedTenantIds = await getAuthorizedTenantIds(req.user.id);
  const requestedTeamId = req.query?.teamId ? String(req.query.teamId).trim() : "";

  if (requestedTeamId) {
    if (!/^[a-f\d]{24}$/i.test(requestedTeamId)) {
      return res.status(400).json({ message: "Invalid team identifier" });
    }
    if (!authorizedTenantIds.includes(requestedTeamId)) {
      return res.status(403).json({ message: "You do not have access to this team's files" });
    }
  }

  const filter = {
    tenantId: requestedTeamId ? requestedTeamId : { $in: authorizedTenantIds },
    ...(req.query?.type === "pdf" ? { mimetype: "application/pdf" } : {}),
  };
  const files = await File.find(filter).sort({ createdAt: -1 });
  res.json({ files });
}

// GET /api/files/:id/download
export async function downloadTenantFile(req, res) {
  if (!/^[a-f\d]{24}$/i.test(req.params.id)) return res.status(404).json({ message: "File not found" });
  const authorizedTenantIds = await getAuthorizedTenantIds(req.user.id);
  const file = await File.findOne({ _id: req.params.id, tenantId: { $in: authorizedTenantIds } });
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

// DELETE /api/files/:id
export async function deleteTenantFile(req, res) {
  if (!/^[a-f\d]{24}$/i.test(req.params.id)) return res.status(404).json({ message: "File not found" });
  const authorizedTenantIds = await getAuthorizedTenantIds(req.user.id);
  const file = await File.findOne({ _id: req.params.id, tenantId: { $in: authorizedTenantIds } });
  if (!file) return res.status(404).json({ message: "File not found" });

  await File.deleteOne({ _id: file._id });

  if (file.chunkCount > 0) {
    await deleteDocumentVectors({ attachmentId: file._id, chunkCount: file.chunkCount })
      .catch((error) => logger.error({ err: error, fileId: String(file._id) }, "Could not remove Pinecone vectors for deleted document"));
  }
  if (file.publicId) {
    await deleteCloudinaryAsset(file.publicId, file.resourceType || "raw")
      .catch((error) => logger.error({ err: error, publicId: file.publicId }, "Could not remove deleted file from Cloudinary"));
  } else if (file.filename) {
    await fs.unlink(path.join(uploadDir, file.filename)).catch((error) => {
      if (error.code !== "ENOENT") {
        logger.error({ err: error, filename: file.filename }, "Could not remove legacy local upload");
      }
    });
  }

  logger.info({ event: "document_deleted", fileId: String(file._id), tenantId: file.tenantId, userId: req.user.id }, "Document deleted");
  res.json({ message: "File deleted" });
}
