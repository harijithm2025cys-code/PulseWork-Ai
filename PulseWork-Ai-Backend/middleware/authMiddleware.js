import jwt from "jsonwebtoken";
import mongoose from "mongoose";
import User from "../model/User.js";
import { logSecurityEvent } from "../services/securityLog.js";
import { hashAccessToken, isAccessTokenRevoked } from "../services/tokenRevocation.js";
import { JWT_AUDIENCE, JWT_ISSUER } from "../config/jwtConfig.js";

const unauthorized = (req, res) => {
  logSecurityEvent("unauthorized", req);
  return res.status(401).json({ message: "Please log in first" });
};

// Put this before any route that needs a logged-in user
export default async function requireAuth(req, res, next) {
  const authorization = req.get("authorization");
  const match = typeof authorization === "string"
    ? authorization.match(/^Bearer\s+([^\s]+)$/i)
    : null;
  if (!match) return unauthorized(req, res);

  let payload;
  let expiresAt;
  try {
    payload = jwt.verify(match[1], process.env.JWT_SECRET, {
      algorithms: ["HS256"],
      issuer: JWT_ISSUER,
      audience: JWT_AUDIENCE,
    });
    if (
      typeof payload !== "object"
      || typeof payload.sub !== "string"
      || !mongoose.isValidObjectId(payload.sub)
      || !["user", "admin"].includes(payload.role)
      || typeof payload.exp !== "number"
      || !Number.isFinite(payload.exp)
    ) {
      return unauthorized(req, res);
    }
    expiresAt = new Date(payload.exp * 1000);
    if (!Number.isFinite(expiresAt.getTime())) return unauthorized(req, res);
  } catch {
    return unauthorized(req, res);
  }

  const tokenHash = hashAccessToken(match[1]);
  let revoked;
  try {
    revoked = await isAccessTokenRevoked(tokenHash);
  } catch {
    logSecurityEvent("token_revocation_check_failed", req);
    return res.status(503).json({ message: "Authentication service unavailable" });
  }
  if (revoked) return unauthorized(req, res);

  const user = await User.findById(payload.sub).select("role isActive");
  if (!user || user.isActive === false || !["user", "admin"].includes(user.role)) {
    return unauthorized(req, res);
  }
  req.user = { id: String(payload.sub), role: user.role };
  req.auth = {
    tokenHash,
    expiresAt,
  };
  next();
}
