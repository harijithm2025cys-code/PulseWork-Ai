import { test } from "@jest/globals";
import assert from "node:assert/strict";
import { generateAIText } from "../services/aiProvider.js";

const options = {
  prompt: "Write a short summary",
  systemInstruction: "Be concise",
  generationConfig: { temperature: 0.2, maxOutputTokens: 100 },
};

test("AI provider retries transient responses and parses the successful result", async () => {
  const originalFetch = globalThis.fetch;
  const originalProvider = process.env.AI_PROVIDER;
  const originalApiKey = process.env.OPENAI_API_KEY;
  let calls = 0;
  process.env.AI_PROVIDER = "openai";
  process.env.OPENAI_API_KEY = "test-key";
  globalThis.fetch = async (_url, request) => {
    calls += 1;
    assert.equal(request.headers.Authorization, "Bearer test-key");
    if (calls < 3) return new Response("unavailable", { status: 503 });
    return Response.json({ choices: [{ message: { content: "ready" } }] });
  };

  try {
    assert.equal(await generateAIText(options), "ready");
    assert.equal(calls, 3);
  } finally {
    globalThis.fetch = originalFetch;
    if (originalProvider === undefined) delete process.env.AI_PROVIDER;
    else process.env.AI_PROVIDER = originalProvider;
    if (originalApiKey === undefined) delete process.env.OPENAI_API_KEY;
    else process.env.OPENAI_API_KEY = originalApiKey;
  }
});

test("AI provider does not retry permanent client errors", async () => {
  const originalFetch = globalThis.fetch;
  const originalProvider = process.env.AI_PROVIDER;
  const originalApiKey = process.env.OPENAI_API_KEY;
  let calls = 0;
  process.env.AI_PROVIDER = "openai";
  process.env.OPENAI_API_KEY = "test-key";
  globalThis.fetch = async () => {
    calls += 1;
    return new Response("invalid request", { status: 400 });
  };

  try {
    await assert.rejects(generateAIText(options), { code: "request_error" });
    assert.equal(calls, 1);
  } finally {
    globalThis.fetch = originalFetch;
    if (originalProvider === undefined) delete process.env.AI_PROVIDER;
    else process.env.AI_PROVIDER = originalProvider;
    if (originalApiKey === undefined) delete process.env.OPENAI_API_KEY;
    else process.env.OPENAI_API_KEY = originalApiKey;
  }
});

test("AI provider opens its circuit after repeated transient failures", async () => {
  const originalFetch = globalThis.fetch;
  const originalProvider = process.env.AI_PROVIDER;
  const originalApiKey = process.env.OPENAI_API_KEY;
  let calls = 0;
  process.env.AI_PROVIDER = "openai";
  process.env.OPENAI_API_KEY = "test-key";
  globalThis.fetch = async () => {
    calls += 1;
    return new Response("unavailable", { status: 503 });
  };

  try {
    await assert.rejects(generateAIText(options), { status: 503 });
    await assert.rejects(generateAIText(options), { status: 503 });
    assert.equal(calls, 5);
    await assert.rejects(generateAIText(options), { code: "circuit_open" });
    assert.equal(calls, 5);
  } finally {
    globalThis.fetch = originalFetch;
    if (originalProvider === undefined) delete process.env.AI_PROVIDER;
    else process.env.AI_PROVIDER = originalProvider;
    if (originalApiKey === undefined) delete process.env.OPENAI_API_KEY;
    else process.env.OPENAI_API_KEY = originalApiKey;
  }
});
