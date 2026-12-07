import { logger } from "./logger.js";

const GEMINI_API_URL = "https://generativelanguage.googleapis.com/v1beta/models";
const OPENAI_API_URL = "https://api.openai.com/v1/chat/completions";
const DEFAULT_TIMEOUT_MS = 15_000;
const MAX_ATTEMPTS = 3;
const RETRY_DELAY_MS = 250;
const CIRCUIT_FAILURE_THRESHOLD = 5;
const CIRCUIT_OPEN_MS = 30_000;

export class AIProviderError extends Error {
  constructor(message, status = 503, code = "provider_error") {
    super(message);
    this.status = status;
    this.code = code;
  }
}

async function parseProviderResponse(response, provider) {
  let result;
  try {
    result = await response.json();
  } catch {
    throw new AIProviderError(`${provider} returned an invalid response`, 502);
  }
  const text = provider === "Gemini"
    ? result.candidates?.[0]?.content?.parts?.map((part) => part.text || "").join("").trim()
    : result.choices?.[0]?.message?.content?.trim();
  if (!text) throw new AIProviderError(`${provider} returned an empty response`, 502);
  return text;
}

async function fetchWithTimeout(url, options, timeoutMs, provider) {
  try {
    return await fetch(url, {
      ...options,
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (error) {
    const timedOut = error.name === "TimeoutError" || error.name === "AbortError";
    throw new AIProviderError(
      timedOut ? `${provider} generation timed out` : `${provider} service is unavailable`,
      timedOut ? 504 : 502
    );
  }
}

async function generateWithGemini({ prompt, systemInstruction, generationConfig, timeoutMs }) {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) throw new AIProviderError("AI generation is not configured", 503, "not_configured");

  const model = process.env.GEMINI_MODEL || "gemini-2.5-flash";
  const url = `${GEMINI_API_URL}/${encodeURIComponent(model)}:generateContent`;
  const response = await fetchWithTimeout(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-goog-api-key": apiKey,
    },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: systemInstruction }] },
      contents: [{ role: "user", parts: [{ text: prompt }] }],
      generationConfig,
    }),
  }, timeoutMs, "Gemini");

  if (!response.ok) {
    logger.warn({ provider: "gemini", statusCode: response.status }, "AI provider request failed");
    const configurationError = response.status === 401 || response.status === 403 || response.status === 404;
    const transientError = response.status === 429 || response.status >= 500;
    throw new AIProviderError(
      response.status === 401 || response.status === 403
        ? "Gemini rejected the API key. Check GEMINI_API_KEY."
        : response.status === 404
          ? "The configured Gemini model was not found. Check GEMINI_MODEL."
          : "Could not generate an AI response. Please try again later.",
      transientError ? 503 : 502,
      configurationError ? "configuration_error" : transientError ? "provider_error" : "request_error"
    );
  }
  return parseProviderResponse(response, "Gemini");
}

async function generateWithOpenAI({ prompt, systemInstruction, generationConfig, timeoutMs }) {
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) throw new AIProviderError("OpenAI generation is not configured", 503, "not_configured");

  const response = await fetchWithTimeout(OPENAI_API_URL, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model: process.env.OPENAI_MODEL || "gpt-4o-mini",
      messages: [
        { role: "system", content: systemInstruction },
        { role: "user", content: prompt },
      ],
      temperature: generationConfig?.temperature,
      max_tokens: generationConfig?.maxOutputTokens,
      ...(generationConfig?.responseMimeType === "application/json"
        ? { response_format: { type: "json_object" } }
        : {}),
    }),
  }, timeoutMs, "OpenAI");

  if (!response.ok) {
    logger.warn({ provider: "openai", statusCode: response.status }, "AI provider request failed");
    const configurationError = response.status === 401 || response.status === 403 || response.status === 404;
    const transientError = response.status === 429 || response.status >= 500;
    throw new AIProviderError(
      response.status === 401 || response.status === 403
        ? "OpenAI rejected the API key. Check OPENAI_API_KEY."
        : response.status === 404
          ? "The configured OpenAI model was not found. Check OPENAI_MODEL."
        : "Could not generate an AI response. Please try again later.",
      transientError ? 503 : 502,
      configurationError ? "configuration_error" : transientError ? "provider_error" : "request_error"
    );
  }
  return parseProviderResponse(response, "OpenAI");
}

const providers = Object.freeze({
  gemini: generateWithGemini,
  openai: generateWithOpenAI,
});
const circuits = new Map();

function getCircuit(providerName) {
  if (!circuits.has(providerName)) {
    circuits.set(providerName, { failures: 0, openedAt: 0, probeInProgress: false });
  }
  return circuits.get(providerName);
}

function isTransient(error) {
  return error instanceof AIProviderError
    && [502, 503, 504].includes(error.status)
    && !["not_configured", "configuration_error", "request_error", "circuit_open"].includes(error.code);
}

async function callProvider(providerName, provider, options) {
  const circuit = getCircuit(providerName);
  const now = Date.now();
  if (circuit.openedAt && now - circuit.openedAt < CIRCUIT_OPEN_MS) {
    throw new AIProviderError("AI provider is temporarily unavailable", 503, "circuit_open");
  }
  const isProbe = Boolean(circuit.openedAt);
  if (isProbe && circuit.probeInProgress) {
    throw new AIProviderError("AI provider is temporarily unavailable", 503, "circuit_open");
  }
  if (isProbe) circuit.probeInProgress = true;

  try {
    const result = await provider(options);
    circuit.failures = 0;
    circuit.openedAt = 0;
    return result;
  } catch (error) {
    if (isTransient(error)) {
      circuit.failures += 1;
      if (circuit.failures >= CIRCUIT_FAILURE_THRESHOLD) circuit.openedAt = Date.now();
    }
    throw error;
  } finally {
    if (isProbe) circuit.probeInProgress = false;
  }
}

const delay = (duration) => new Promise((resolve) => setTimeout(resolve, duration));

export async function generateAIText(options) {
  const providerName = process.env.AI_PROVIDER || "gemini";
  const provider = providers[providerName];
  if (!provider) throw new AIProviderError(`AI provider "${providerName}" is not supported`, 503);
  const providerOptions = { ...options, timeoutMs: options.timeoutMs || DEFAULT_TIMEOUT_MS };

  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt += 1) {
    try {
      return await callProvider(providerName, provider, providerOptions);
    } catch (error) {
      if (!isTransient(error) || attempt === MAX_ATTEMPTS - 1) throw error;
      await delay(RETRY_DELAY_MS * (2 ** attempt));
    }
  }
  throw new AIProviderError("Could not generate an AI response", 503);
}
