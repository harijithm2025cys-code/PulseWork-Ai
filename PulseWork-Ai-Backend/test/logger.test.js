import { expect, test, beforeAll as before, afterAll as after } from "@jest/globals";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";

const tempRoot = mkdtempSync(path.join(os.tmpdir(), "pulsework-winston-logs-"));
const appLogDir = path.join(tempRoot, "http-logs");

process.env.JWT_SECRET = "test_secret_test_secret_test_secret_123";
process.env.CORS_ORIGINS = "http://localhost:5173";
process.env.LOG_DIR = appLogDir;
process.env.LOG_TO_CONSOLE = "false";

const { closeLogger, createLoggerInstance } = await import("../config/logger.js");
const { default: app } = await import("../app.js");
const { default: User } = await import("../model/User.js");

let server;
let base;

function findLogFile(dir, prefix) {
  const files = readdirSync(dir).filter((name) => name.startsWith(`${prefix}-`) && name.endsWith(".log"));
  assert.ok(files.length > 0, `Expected ${prefix}-*.log file in ${dir}`);
  return path.join(dir, files.sort().pop());
}

function readJsonLines(filePath) {
  return readFileSync(filePath, "utf8")
    .split(/\r?\n/)
    .filter(Boolean)
    .map((line) => JSON.parse(line));
}

async function waitForFileLine(dir, prefix, predicate, timeoutMs = 1500) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const files = readdirSync(dir).filter((name) => name.startsWith(`${prefix}-`) && name.endsWith(".log"));
    if (files.length) {
      const entries = readJsonLines(path.join(dir, files.sort().pop()));
      const match = entries.find(predicate);
      if (match) return match;
    }
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  throw new Error(`Timed out waiting for matching log entry in ${prefix}-*.log`);
}

before(async () => {
  await new Promise((resolve) => (server = app.listen(0, "127.0.0.1", resolve)));
  base = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  if (server) await new Promise((resolve) => server.close(resolve));
  await closeLogger();
  rmSync(tempRoot, { recursive: true, force: true });
});

test("logger creates logs directory automatically and routes info, error, and security events to separate files", async () => {
  const customDir = path.join(tempRoot, "nested", "logs");
  assert.equal(existsSync(customDir), false);

  const instance = createLoggerInstance({
    logDir: customDir,
    level: "info",
    retentionDays: 14,
    console: false,
  });

  try {
    assert.equal(existsSync(customDir), true);
    instance.logger.info({ event: "custom_info" }, "Info entry");
    instance.logger.error({ err: new Error("Boom"), requestId: "req-1" }, "Error entry");
    instance.securityLogger.warn({ type: "failed_login", requestId: "req-2" }, "Security entry");
    await instance.close();

    const appEntries = readJsonLines(findLogFile(customDir, "app"));
    const errorEntries = readJsonLines(findLogFile(customDir, "error"));
    const securityEntries = readJsonLines(findLogFile(customDir, "security"));

    assert.ok(appEntries.some((entry) => entry.message === "Info entry" && entry.level === "info" && Boolean(entry.timestamp)));
    assert.ok(appEntries.some((entry) => entry.message === "Error entry"));
    assert.ok(appEntries.some((entry) => entry.message === "Security entry"));

    assert.equal(errorEntries.length, 1);
    assert.equal(errorEntries[0].message, "Error entry");
    assert.equal(errorEntries[0].level, "error");

    assert.equal(securityEntries.length, 1);
    assert.equal(securityEntries[0].type, "failed_login");
  } finally {
    await instance.close().catch(() => {});
  }
});

test("logger redacts passwords, tokens, auth headers, cookies, and secret keys", async () => {
  const redactDir = path.join(tempRoot, "redact-logs");
  const instance = createLoggerInstance({
    logDir: redactDir,
    level: "info",
    console: false,
  });

  try {
    instance.logger.info({
      password: "super-secret-password",
      token: "raw-jwt-token-value",
      nested: {
        password: "nested-password",
        token: "nested-token",
      },
      req: {
        headers: {
          authorization: "Bearer secret-bearer",
          cookie: "pulsework_refresh=secret-cookie",
        },
      },
      JWT_SECRET: "jwt-secret-value",
      GEMINI_API_KEY: "gemini-secret-value",
      CLOUDINARY_API_SECRET: "cloudinary-secret-value",
      MONGODB_URI: "mongodb+srv://user:pass@cluster.example.net/db",
    }, "Redaction test");
    await instance.close();

    const rawLog = readFileSync(findLogFile(redactDir, "app"), "utf8");
    for (const secret of [
      "super-secret-password",
      "raw-jwt-token-value",
      "nested-password",
      "nested-token",
      "Bearer secret-bearer",
      "pulsework_refresh=secret-cookie",
      "jwt-secret-value",
      "gemini-secret-value",
      "cloudinary-secret-value",
      "mongodb+srv://user:pass@cluster.example.net/db",
    ]) {
      assert.equal(rawLog.includes(secret), false, `Secret "${secret}" must be redacted from logs`);
    }
    const [entry] = readJsonLines(findLogFile(redactDir, "app"));
    assert.equal(entry.password, "[REDACTED]");
    assert.equal(entry.token, "[REDACTED]");
    assert.equal(entry.req.headers.authorization, "[REDACTED]");
    assert.equal(entry.req.headers.cookie, "[REDACTED]");
    assert.equal(entry.JWT_SECRET, "[REDACTED]");
    assert.equal(entry.GEMINI_API_KEY, "[REDACTED]");
    assert.equal(entry.CLOUDINARY_API_SECRET, "[REDACTED]");
    assert.equal(entry.MONGODB_URI, "[REDACTED]");
  } finally {
    await instance.close().catch(() => {});
  }
});

test("failed login writes to security log and 500 error writes to error log without leaking stack", async () => {
  const originalFindOne = User.findOne;
  try {
    User.findOne = () => ({ select: async () => null });
    const failedLoginRes = await fetch(`${base}/api/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: "nobody@example.com", password: "WrongPassword123!" }),
    });
    assert.equal(failedLoginRes.status, 401);
    assert.ok(failedLoginRes.headers.get("x-request-id"));

    User.findOne = () => ({
      select: async () => {
        throw new Error("Simulated database crash");
      },
    });
    const errorRes = await fetch(`${base}/api/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: "user@example.com", password: "SomePassword123!" }),
    });
    assert.equal(errorRes.status, 500);
    const errorRequestId = errorRes.headers.get("x-request-id");
    assert.ok(errorRequestId);
    const errorBody = await errorRes.json();
    expect(errorBody).toEqual({ message: "Server error" });
    assert.equal(JSON.stringify(errorBody).includes("Simulated database crash"), false);

    const securityEntry = await waitForFileLine(
      appLogDir,
      "security",
      (entry) => entry.type === "failed_login" && entry.method === "POST" && entry.path === "/api/auth/login"
    );
    assert.equal(securityEntry.type, "failed_login");

    const crashEntry = await waitForFileLine(
      appLogDir,
      "error",
      (entry) => entry.requestId === errorRequestId && entry.message === "request failed"
    );
    assert.equal(crashEntry.method, "POST");
    assert.equal(crashEntry.path, "/api/auth/login");
    assert.match(crashEntry.stack || crashEntry.err?.stack || "", /Simulated database crash/);

    const rawErrorLog = readFileSync(findLogFile(appLogDir, "error"), "utf8");
    assert.equal(rawErrorLog.includes("SomePassword123!"), false);
  } finally {
    User.findOne = originalFindOne;
  }
});
