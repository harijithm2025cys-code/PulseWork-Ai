import { test } from "@jest/globals";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { loadEnv } from "../config/loadEnv.js";
import { validateEnv } from "../config/env.js";

const runtimeEnv = {
  MONGODB_URI: "mongodb://localhost:27017/pulsework",
  JWT_SECRET: "a-secure-test-secret-that-is-at-least-32-characters",
};

test("environment validation applies safe defaults and accepts runtime configuration", () => {
  const parsed = validateEnv(runtimeEnv, { requireRuntime: true });

  assert.equal(parsed.PORT, 5000);
  assert.equal(parsed.LOG_LEVEL, "info");
  assert.equal(parsed.APP_URL, "http://localhost:5173");
});

test("DATABASE_URL and FRONTEND_URL are accepted alongside MONGODB_URI and CORS_ORIGINS", () => {
  const parsed = validateEnv({
    DATABASE_URL: "mongodb://db.example:27017/pulsework",
    FRONTEND_URL: "https://pulsework.vercel.app,https://preview.vercel.app",
    JWT_SECRET: runtimeEnv.JWT_SECRET,
  }, { requireRuntime: true });

  assert.equal(parsed.DATABASE_URL, "mongodb://db.example:27017/pulsework");
  assert.equal(parsed.MONGODB_URI, "mongodb://db.example:27017/pulsework");
  assert.equal(parsed.APP_URL, "https://pulsework.vercel.app");
  const withTrailingSlash = validateEnv({
    DATABASE_URL: "mongodb://db.example:27017/pulsework",
    FRONTEND_URL: "https://pulse-work-ai-alpha.vercel.app/",
    JWT_SECRET: runtimeEnv.JWT_SECRET,
  }, { requireRuntime: true });
  assert.equal(withTrailingSlash.FRONTEND_URL, "https://pulse-work-ai-alpha.vercel.app/");
});

test("runtime validation reports missing required values", () => {
  assert.throws(
    () => validateEnv({}, { requireRuntime: true }),
    /MONGODB_URI, JWT_SECRET must be set/
  );
});

test("MONGO_URI, MONGODB_USERNAME, and MONGODB_PASSWORD are accepted with MONGODB_URI taking precedence", () => {
  const withEmbedded = validateEnv({
    MONGODB_URI: "mongodb://embedded:pw@localhost:27017/pulsework",
    MONGO_URI: "mongodb://127.0.0.1:27017/fallback",
    MONGODB_USERNAME: "pulsework",
    MONGODB_PASSWORD: "secret",
    JWT_SECRET: runtimeEnv.JWT_SECRET,
  }, { requireRuntime: true });
  assert.equal(withEmbedded.MONGODB_URI, "mongodb://embedded:pw@localhost:27017/pulsework");

  const fallbackOnly = validateEnv({
    MONGO_URI: "mongodb://127.0.0.1:27017/pulsework",
    MONGODB_USERNAME: "pulsework",
    MONGODB_PASSWORD: "secret",
    JWT_SECRET: runtimeEnv.JWT_SECRET,
  }, { requireRuntime: true });
  assert.equal(fallbackOnly.MONGODB_URI, "mongodb://pulsework:secret@127.0.0.1:27017/pulsework");
});

test("the documented placeholder JWT secret is rejected", () => {
  assert.throws(
    () => validateEnv({
      ...runtimeEnv,
      JWT_SECRET: "replace-with-a-random-secret-at-least-32-characters",
    }),
    /must be replaced with a unique random value/
  );
});

test("invalid or partial provider configuration fails before startup", () => {
  assert.throws(
    () => validateEnv({ ...runtimeEnv, CLOUDINARY_CLOUD_NAME: "cloud" }),
    /configure all three Cloudinary variables/
  );
  assert.throws(
    () => validateEnv({ ...runtimeEnv, REDIS_URL: "http://localhost:6379" }),
    /must use redis:\/\/ or rediss:\/\//
  );
  assert.equal(validateEnv({ ...runtimeEnv, TRUST_PROXY: "loopback,10.0.0.0/8" }).TRUST_PROXY, "loopback,10.0.0.0/8");
  assert.throws(
    () => validateEnv({ ...runtimeEnv, TRUST_PROXY: "not-a-proxy" }),
    /must be a boolean, hop count, proxy keyword/
  );
});

test("loadEnv prefers .env overrides and falls back to .env.<NODE_ENV> defaults", () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), "pulsework-load-env-"));
  const originalEnv = { ...process.env };
  writeFileSync(path.join(dir, ".env"), "PORT=7777\n");
  writeFileSync(path.join(dir, ".env.production"), "PORT=5000\nTRUST_PROXY=1\n");

  try {
    process.env.NODE_ENV = "production";
    delete process.env.PORT;
    delete process.env.TRUST_PROXY;
    loadEnv(dir);
    assert.equal(process.env.PORT, "7777");
    assert.equal(process.env.TRUST_PROXY, "1");
  } finally {
    for (const key of Object.keys(process.env)) {
      if (!(key in originalEnv)) delete process.env[key];
      else process.env[key] = originalEnv[key];
    }
    rmSync(dir, { recursive: true, force: true });
  }
});
