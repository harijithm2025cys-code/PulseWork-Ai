import jwt from "jsonwebtoken";
import mongoose from "mongoose";
import User from "../model/User.js";
import { logSecurityEvent } from "./securityLog.js";
import { hashAccessToken, isAccessTokenRevoked } from "./tokenRevocation.js";
import { JWT_AUDIENCE, JWT_ISSUER } from "../config/jwtConfig.js";

export class AuthenticationServiceUnavailable extends Error {}

export async function authenticateAccessToken(token, request) {
  let payload;
  try {
    payload = jwt.verify(token, process.env.JWT_SECRET, {
      algorithms: ["HS256"],
      issuer: JWT_ISSUER,
      audience: JWT_AUDIENCE,
    });
  } catch {
    return null;
  }
  if (
    typeof payload !== "object" ||
    typeof payload.sub !== "string" ||
    !mongoose.isValidObjectId(payload.sub) ||
    !["user", "admin"].includes(payload.role) ||
    typeof payload.exp !== "number" ||
    !Number.isFinite(payload.exp) ||
    (payload.familyId !== undefined && typeof payload.familyId !== "string") ||
    (payload.tokenVersion !== undefined
      && (!Number.isInteger(payload.tokenVersion) || payload.tokenVersion < 0))
  ) {
    return null;
  }

  const expiresAt = new Date(payload.exp * 1000);
  if (!Number.isFinite(expiresAt.getTime())) return null;
  const tokenHash = hashAccessToken(token);
  let revoked;
  try {
    revoked = await isAccessTokenRevoked(tokenHash);
  } catch (error) {
    logSecurityEvent("token_revocation_check_failed", request);
    throw new AuthenticationServiceUnavailable("Authentication service unavailable", { cause: error });
  }
  if (revoked) return null;

  const user = await User.findById(payload.sub).select("role isActive emailVerified tokenVersion");
  if (!user || user.isActive === false || !["user", "admin"].includes(user.role)) return null;
  if (user.emailVerified === false) return null;
  if ((user.tokenVersion || 0) !== (payload.tokenVersion || 0)) return null;
  return {
    user: { id: String(user._id || user.id), role: user.role },
    auth: { tokenHash, expiresAt, familyId: payload.familyId },
  };
}
