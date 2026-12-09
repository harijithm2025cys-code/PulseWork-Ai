import { test, afterAll } from "@jest/globals";
import { closeLogger } from "../config/logger.js";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import jwt from "jsonwebtoken";
import AIDailyUsage from "../model/AIDailyUsage.js";
import AIUsageLog from "../model/AIUsageLog.js";
import RevokedToken from "../model/RevokedToken.js";
import User from "../model/User.js";
import { JWT_AUDIENCE, JWT_ISSUER } from "../config/jwtConfig.js";

process.env.JWT_SECRET = "test_secret_test_secret_test_secret_123";
process.env.CORS_ORIGINS = "http://localhost:5173";
process.env.TRUST_PROXY = "1";
delete process.env.MONGO_URI;
delete process.env.MONGODB_USERNAME;
delete process.env.MONGODB_PASSWORD;

const { default: app } = await import("../app.js");

const signToken = (userId) => jwt.sign(
  { sub: userId, role: "user", tokenVersion: 0 },
  process.env.JWT_SECRET,
  { issuer: JWT_ISSUER, audience: JWT_AUDIENCE, expiresIn: "15m", jwtid: randomUUID() }
);

test("app configures trust proxy from TRUST_PROXY and keys rate limits by authenticated user id", async () => {
  assert.equal(app.get("trust proxy"), 1);

  const originalUserFindById = User.findById;
  const originalRevokedExists = RevokedToken.exists;
  const originalDailyUsage = AIDailyUsage.findOneAndUpdate;
  const originalDailyUpdate = AIDailyUsage.updateOne;
  const originalUsageLog = AIUsageLog.create;
  const originalGeminiKey = process.env.GEMINI_API_KEY;
  delete process.env.GEMINI_API_KEY;

  RevokedToken.exists = async () => null;
  User.findById = (id) => ({
    select: async () => ({
      id: String(id),
      _id: String(id),
      role: "user",
      isActive: true,
      emailVerified: true,
      tokenVersion: 0,
    }),
  });
  AIDailyUsage.findOneAndUpdate = async () => ({ _id: "quota", count: 1 });
  AIDailyUsage.updateOne = async () => ({ acknowledged: true });
  AIUsageLog.create = async () => ({});

  const server = await new Promise((resolve) => {
    const instance = app.listen(0, "127.0.0.1", () => resolve(instance));
  });
  const base = `http://127.0.0.1:${server.address().port}`;
  const userOneToken = signToken("64b000000000000000000077");
  const userTwoToken = signToken("64b000000000000000000078");

  try {
    // 10 requests from different forwarded IPs share userOne's rate-limit bucket
    for (let i = 0; i < 10; i += 1) {
      const res = await fetch(`${base}/api/ai/task-description`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${userOneToken}`,
          "X-Forwarded-For": `198.51.100.${i + 1}`,
        },
        body: JSON.stringify({ title: "Prepare sprint summary" }),
      });
      assert.equal(res.status, 503);
    }

    const limitedRes = await fetch(`${base}/api/ai/task-description`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${userOneToken}`,
        "X-Forwarded-For": "203.0.113.99",
      },
      body: JSON.stringify({ title: "Prepare sprint summary" }),
    });
    assert.equal(limitedRes.status, 429);

    // Another user from the same IP is keyed separately and is not blocked
    const otherUserRes = await fetch(`${base}/api/ai/task-description`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${userTwoToken}`,
        "X-Forwarded-For": "203.0.113.99",
      },
      body: JSON.stringify({ title: "Prepare sprint summary" }),
    });
    assert.equal(otherUserRes.status, 503);
  } finally {
    await new Promise((resolve) => server.close(resolve));
    User.findById = originalUserFindById;
    RevokedToken.exists = originalRevokedExists;
    AIDailyUsage.findOneAndUpdate = originalDailyUsage;
    AIDailyUsage.updateOne = originalDailyUpdate;
    AIUsageLog.create = originalUsageLog;
    if (originalGeminiKey !== undefined) process.env.GEMINI_API_KEY = originalGeminiKey;
  }
});

afterAll(async () => {
  await closeLogger();
});
