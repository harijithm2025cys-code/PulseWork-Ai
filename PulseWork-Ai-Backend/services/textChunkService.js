export function splitIntoChunks(text, chunkSize = 2000, overlap = 200) {
  const normalized = String(text || "").replace(/\r\n/g, "\n").trim();
  if (!normalized) return [];
  if (chunkSize <= 0 || overlap < 0 || overlap >= chunkSize) {
    throw new Error("Invalid chunking configuration");
  }

  const chunks = [];
  const step = chunkSize - overlap;
  for (let i = 0; i < normalized.length; i += step) {
    const chunk = normalized.slice(i, i + chunkSize).trim();
    if (chunk) chunks.push(chunk);
    if (i + chunkSize >= normalized.length) break;
  }
  return chunks;
}

export default splitIntoChunks;
