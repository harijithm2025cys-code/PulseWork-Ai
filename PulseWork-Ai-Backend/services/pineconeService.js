import { getPineconeIndex, isPineconeConfigured } from "../config/pinecone.js";

const UPSERT_BATCH_SIZE = 100;

export async function storeChunks({ chunks, embeddings, attachmentId, tenantId, filename, index }) {
  if (!tenantId) throw new Error("tenantId is required to store vectors");
  const targetIndex = index || getPineconeIndex();

  const records = chunks.map((chunk, i) => ({
    id: `${attachmentId}-chunk-${i}`,
    values: embeddings[i],
    metadata: {
      attachmentId: String(attachmentId),
      tenantId: String(tenantId),
      filename: String(filename || ""),
      chunkIndex: i,
      text: chunk,
    },
  }));

  for (let start = 0; start < records.length; start += UPSERT_BATCH_SIZE) {
    await targetIndex.upsert({
      records: records.slice(start, start + UPSERT_BATCH_SIZE),
    });
  }
  return records.length;
}

export async function queryChunks({ vector, tenantIds, attachmentId, topK = 5, index }) {
  const allowedTenants = (Array.isArray(tenantIds) ? tenantIds : [tenantIds])
    .map(String)
    .filter(Boolean);
  if (!allowedTenants.length) {
    throw Object.assign(new Error("Authorized tenant scope is required for vector search"), { status: 403 });
  }

  const targetIndex = index || getPineconeIndex();
  const filter = {
    tenantId: allowedTenants.length === 1
      ? { $eq: allowedTenants[0] }
      : { $in: allowedTenants },
    ...(attachmentId ? { attachmentId: { $eq: String(attachmentId) } } : {}),
  };

  const results = await targetIndex.query({
    vector,
    topK,
    filter,
    includeMetadata: true,
  });
  return results?.matches || [];
}

export async function deleteDocumentVectors({ attachmentId, chunkCount = 0, index }) {
  if (!attachmentId || chunkCount <= 0) return;
  if (!index && !isPineconeConfigured()) return;

  const targetIndex = index || getPineconeIndex();
  const ids = Array.from({ length: chunkCount }, (_, i) => `${attachmentId}-chunk-${i}`);
  for (let start = 0; start < ids.length; start += UPSERT_BATCH_SIZE) {
    await targetIndex.deleteMany({ ids: ids.slice(start, start + UPSERT_BATCH_SIZE) });
  }
}

export default storeChunks;
