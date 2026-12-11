import { Pinecone } from "@pinecone-database/pinecone";

const DEFAULT_INDEX_NAME = "pulseworks-vectors-2048";

let client;
let cachedApiKey = "";

export const isPineconeConfigured = () => Boolean(process.env.PINECONE_API_KEY);
export const getPineconeIndexName = () => process.env.PINECONE_INDEX_NAME || DEFAULT_INDEX_NAME;

export function getPineconeClient() {
  const apiKey = process.env.PINECONE_API_KEY;
  if (!apiKey) {
    throw Object.assign(new Error("Pinecone is not configured"), { status: 503 });
  }
  if (!client || cachedApiKey !== apiKey) {
    client = new Pinecone({ apiKey });
    cachedApiKey = apiKey;
  }
  return client;
}

export function getPineconeIndex() {
  return getPineconeClient().index({ name: getPineconeIndexName() });
}
