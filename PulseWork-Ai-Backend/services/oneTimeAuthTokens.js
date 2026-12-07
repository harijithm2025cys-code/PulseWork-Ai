import { createHash, randomBytes } from "node:crypto";
import OneTimeAuthToken from "../model/OneTimeAuthToken.js";

export const hashOneTimeToken = (token) => createHash("sha256").update(token).digest("hex");

export async function createOneTimeAuthToken(userId, purpose, lifetimeMs, session) {
  const token = randomBytes(32).toString("base64url");
  const record = {
    userId,
    purpose,
    tokenHash: hashOneTimeToken(token),
    expiresAt: new Date(Date.now() + lifetimeMs),
  };
  if (session) await OneTimeAuthToken.create([record], { session });
  else await OneTimeAuthToken.create(record);
  return token;
}
