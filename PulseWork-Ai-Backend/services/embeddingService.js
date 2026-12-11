import { AIProviderError } from "./aiProvider.js";

const GEMINI_API_URL = "https://generativelanguage.googleapis.com/v1beta/models";
const OPENAI_EMBEDDINGS_URL = "https://api.openai.com/v1/embeddings";
const DEFAULT_TIMEOUT_MS = 20_000;
const DEFAULT_DIMENSION = 2048;

function getDimension() {
  const parsed = Number.parseInt(process.env.PINECONE_DIMENSION || String(DEFAULT_DIMENSION), 10);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : DEFAULT_DIMENSION;
}

async function fetchEmbeddingWithTimeout(url, options) {
  try {
    return await fetch(url, {
      ...options,
      signal: AbortSignal.timeout(DEFAULT_TIMEOUT_MS),
    });
  } catch (error) {
    const timedOut = error.name === "TimeoutError" || error.name === "AbortError";
    throw new AIProviderError(
      timedOut ? "Embedding request timed out" : "Embedding service is unavailable",
      timedOut ? 504 : 502
    );
  }
}

async function embedWithGemini(text, dimension) {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) throw new AIProviderError("AI embeddings are not configured", 503, "not_configured");

  const model = process.env.GEMINI_EMBEDDING_MODEL || "gemini-embedding-001";
  const url = `${GEMINI_API_URL}/${encodeURIComponent(model)}:embedContent`;
  const response = await fetchEmbeddingWithTimeout(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-goog-api-key": apiKey,
    },
    body: JSON.stringify({
      content: { parts: [{ text }] },
      outputDimensionality: dimension,
    }),
  });
  if (!response.ok) {
    throw new AIProviderError("Gemini embedding generation failed", response.status >= 500 ? 502 : 400);
  }
  const data = await response.json();
  const values = data?.embedding?.values || data?.embeddings?.[0]?.values;
  if (!Array.isArray(values) || !values.length) {
    throw new AIProviderError("Gemini returned an invalid embedding", 502);
  }
  return values;
}

async function embedWithOpenAI(text, dimension) {
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) throw new AIProviderError("AI embeddings are not configured", 503, "not_configured");

  const model = process.env.OPENAI_EMBEDDING_MODEL || "text-embedding-3-small";
  const response = await fetchEmbeddingWithTimeout(OPENAI_EMBEDDINGS_URL, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({ model, input: text, dimensions: dimension }),
  });
  if (!response.ok) {
    throw new AIProviderError("OpenAI embedding generation failed", response.status >= 500 ? 502 : 400);
  }
  const data = await response.json();
  const values = data?.data?.[0]?.embedding;
  if (!Array.isArray(values) || !values.length) {
    throw new AIProviderError("OpenAI returned an invalid embedding", 502);
  }
  return values;
}

export async function generateEmbedding(text) {
  const input = String(text || "").trim();
  if (!input) throw Object.assign(new Error("Embedding input text cannot be empty"), { status: 400 });

  const dimension = getDimension();
  const provider = process.env.AI_PROVIDER || "gemini";
  if (provider === "openai") return embedWithOpenAI(input, dimension);
  return embedWithGemini(input, dimension);
}

export async function generateEmbeddings(chunks) {
  const embeddings = [];
  for (const chunk of chunks) {
    embeddings.push(await generateEmbedding(chunk));
  }
  return embeddings;
}
