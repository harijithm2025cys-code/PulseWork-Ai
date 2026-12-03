const GEMINI_API_URL = "https://generativelanguage.googleapis.com/v1beta/models";
const GEMINI_TIMEOUT_MS = 15_000;

export class AIProviderError extends Error {
  constructor(message, status = 503, code = "provider_error") {
    super(message);
    this.status = status;
    this.code = code;
  }
}

async function generateWithGemini({ prompt, systemInstruction, generationConfig }) {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) throw new AIProviderError("AI generation is not configured", 503, "not_configured");

  const model = process.env.GEMINI_MODEL || "gemini-2.5-flash";
  const url = `${GEMINI_API_URL}/${encodeURIComponent(model)}:generateContent`;
  let response;
  try {
    response = await fetch(url, {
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
      signal: AbortSignal.timeout(GEMINI_TIMEOUT_MS),
    });
  } catch (error) {
    const timedOut = error.name === "TimeoutError" || error.name === "AbortError";
    throw new AIProviderError(
      timedOut ? "AI generation timed out" : "AI service is unavailable",
      timedOut ? 504 : 502
    );
  }

  if (!response.ok) {
    console.warn(`Gemini request failed with status ${response.status}`);
    throw new AIProviderError(
      response.status === 401 || response.status === 403
        ? "Gemini rejected the API key. Check GEMINI_API_KEY."
        : response.status === 404
          ? "The configured Gemini model was not found. Check GEMINI_MODEL."
          : "Could not generate an AI response. Please try again later.",
      response.status === 429 || response.status >= 500 ? 503 : 502
    );
  }

  let result;
  try {
    result = await response.json();
  } catch {
    throw new AIProviderError("AI service returned an invalid response", 502);
  }
  const text = result.candidates?.[0]?.content?.parts
    ?.map((part) => part.text || "")
    .join("")
    .trim();
  if (!text) throw new AIProviderError("AI service returned an empty response", 502);
  return text;
}

const providers = Object.freeze({ gemini: generateWithGemini });

export async function generateAIText(options) {
  const providerName = process.env.AI_PROVIDER || "gemini";
  const provider = providers[providerName];
  if (!provider) throw new AIProviderError(`AI provider "${providerName}" is not supported`, 503);
  return provider(options);
}
