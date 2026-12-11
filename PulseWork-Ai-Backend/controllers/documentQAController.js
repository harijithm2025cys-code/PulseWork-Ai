import File from "../model/File.js";
import { isPineconeConfigured } from "../config/pinecone.js";
import { generateEmbedding } from "../services/embeddingService.js";
import { queryChunks } from "../services/pineconeService.js";
import { generateDocumentAnswer } from "../services/geminiService.js";
import { getAuthorizedTenantIds } from "../services/tenantAccess.js";
import { logSecurityEvent } from "../services/securityLog.js";
import { AIProviderError } from "../services/aiProvider.js";
import { logger } from "../config/logger.js";

// POST /api/document-qa/ask
export async function askDocument(req, res) {
  if (!isPineconeConfigured()) {
    return res.status(503).json({ success: false, message: "Pinecone vector database is not configured" });
  }

  const { question, attachmentId, teamId } = req.body;
  const authorizedTenantIds = await getAuthorizedTenantIds(req.user.id);

  if (teamId && !authorizedTenantIds.includes(String(teamId))) {
    logSecurityEvent("forbidden", req);
    return res.status(403).json({ success: false, message: "You do not have access to this team" });
  }

  let scopedTenantIds = teamId ? [String(teamId)] : authorizedTenantIds;
  if (attachmentId) {
    const file = await File.findById(attachmentId).select("_id originalName tenantId chunkCount");
    if (!file) {
      return res.status(404).json({ success: false, message: "Document not found" });
    }
    if (!authorizedTenantIds.includes(String(file.tenantId)) || (teamId && String(file.tenantId) !== String(teamId))) {
      logSecurityEvent("forbidden", req);
      return res.status(403).json({ success: false, message: "You do not have access to this document" });
    }
    scopedTenantIds = [String(file.tenantId)];
  }

  const startedAt = Date.now();
  try {
    const questionEmbedding = await generateEmbedding(question);
    const matches = await queryChunks({
      vector: questionEmbedding,
      tenantIds: scopedTenantIds,
      attachmentId,
      topK: 5,
    });

    const usableMatches = matches.filter((match) => match?.metadata?.text);
    const context = usableMatches.map((match) => match.metadata.text).join("\n\n");
    if (!context) {
      return res.status(404).json({
        success: false,
        message: "No relevant document content found",
      });
    }

    const answer = await generateDocumentAnswer(question, context);
    const sources = usableMatches.map((match) => ({
      attachmentId: match.metadata.attachmentId,
      filename: match.metadata.filename || "Document",
      chunkIndex: match.metadata.chunkIndex,
      score: match.score ?? null,
    }));

    logger.info(
      {
        event: "ai_request",
        type: "document-qa",
        durationMs: Date.now() - startedAt,
        retrievedChunks: usableMatches.length,
        userId: req.user.id,
      },
      "Document Q&A completed"
    );

    return res.json({
      success: true,
      answer,
      retrievedChunks: usableMatches.length,
      sources,
    });
  } catch (error) {
    if (error instanceof AIProviderError) {
      return res.status(error.status).json({ success: false, message: error.message });
    }
    throw error;
  }
}
