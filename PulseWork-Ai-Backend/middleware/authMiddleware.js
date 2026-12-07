import { logSecurityEvent } from "../services/securityLog.js";
import {
  authenticateAccessToken,
  AuthenticationServiceUnavailable,
} from "../services/accessTokenAuth.js";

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

  let identity;
  try {
    identity = await authenticateAccessToken(match[1], req);
  } catch (error) {
    if (!(error instanceof AuthenticationServiceUnavailable)) return next(error);
    return res.status(503).json({ message: "Authentication service unavailable" });
  }
  if (!identity) return unauthorized(req, res);
  req.user = identity.user;
  req.auth = identity.auth;
  next();
}
