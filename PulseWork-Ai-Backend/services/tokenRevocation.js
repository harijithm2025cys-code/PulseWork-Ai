import { createHash } from "node:crypto";
import RevokedToken from "../model/RevokedToken.js";

export function hashAccessToken(token) {
  return createHash("sha256").update(token).digest("hex");
}

export async function isAccessTokenRevoked(tokenHash) {
  return Boolean(await RevokedToken.exists({ tokenHash }));
}

export async function revokeAccessToken({ tokenHash, userId, expiresAt }) {
  try {
    await RevokedToken.updateOne(
      { tokenHash },
      { $setOnInsert: { tokenHash, userId, expiresAt } },
      { upsert: true }
    );
  } catch (error) {
    if (error?.code !== 11000) throw error;
    if (!await RevokedToken.exists({ tokenHash })) throw error;
  }
}
