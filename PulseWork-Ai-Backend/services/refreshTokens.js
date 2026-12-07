import { createHash, randomBytes, randomUUID } from "node:crypto";
import RefreshToken from "../model/RefreshToken.js";
import User from "../model/User.js";
import { withTransaction } from "./transactions.js";

const REFRESH_TOKEN_TTL_MS = 7 * 24 * 60 * 60 * 1000;

export const hashRefreshToken = (token) => createHash("sha256").update(token).digest("hex");

export function newRefreshToken() {
  return randomBytes(32).toString("base64url");
}

export async function createRefreshSession(userId, familyId = randomUUID()) {
  const token = newRefreshToken();
  await RefreshToken.create({
    userId,
    familyId,
    tokenHash: hashRefreshToken(token),
    expiresAt: new Date(Date.now() + REFRESH_TOKEN_TTL_MS),
  });
  return { token, familyId };
}

export async function rotateRefreshToken(rawToken) {
  const oldTokenHash = hashRefreshToken(rawToken);
  const nextToken = newRefreshToken();
  const nextTokenHash = hashRefreshToken(nextToken);
  let outcome = { status: "invalid" };

  await withTransaction(async (session) => {
    outcome = { status: "invalid" };
    const current = await RefreshToken.findOne({ tokenHash: oldTokenHash }).session(session);
    if (!current) return;

    const now = new Date();
    if (current.usedAt || current.revokedAt) {
      await RefreshToken.updateMany(
        { familyId: current.familyId, revokedAt: null },
        { $set: { revokedAt: now } },
        { session }
      );
      outcome = { status: "reuse", familyId: current.familyId };
      return;
    }

    if (current.expiresAt <= now) {
      current.revokedAt = now;
      await current.save({ session });
      return;
    }

    const user = await User.findById(current.userId).session(session);
    if (!user || user.isActive === false || user.emailVerified === false) {
      await RefreshToken.updateMany(
        { familyId: current.familyId, revokedAt: null },
        { $set: { revokedAt: now } },
        { session }
      );
      return;
    }

    current.usedAt = now;
    current.replacedByTokenHash = nextTokenHash;
    await current.save({ session });
    await RefreshToken.create([{
      userId: current.userId,
      familyId: current.familyId,
      tokenHash: nextTokenHash,
      expiresAt: new Date(now.getTime() + REFRESH_TOKEN_TTL_MS),
    }], { session });
    outcome = { status: "rotated", user, token: nextToken, familyId: current.familyId };
  });
  return outcome;
}

export async function revokeRefreshFamily(familyId) {
  if (!familyId) return;
  await RefreshToken.updateMany(
    { familyId, revokedAt: null },
    { $set: { revokedAt: new Date() } }
  );
}

export async function revokeUserRefreshTokens(userId, session) {
  await RefreshToken.updateMany(
    { userId, revokedAt: null },
    { $set: { revokedAt: new Date() } },
    session ? { session } : undefined
  );
}
