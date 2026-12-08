import { securityLogger } from "../config/logger.js";

export function logSecurityEvent(type, req, extra = {}) {
  const safeExtra = Object.fromEntries(
    Object.entries(extra).filter(([key, value]) =>
      !["password", "token", "body"].includes(key.toLowerCase()) &&
      ["string", "number", "boolean"].includes(typeof value)
    )
  );
  const event = {
    type,
    ip: req.ip || req.socket?.remoteAddress || "unknown",
    method: req.method,
    path: (req.originalUrl || req.path || "").split("?")[0],
    requestId: req.id,
    ...(req.user?.id && { userId: req.user.id }),
    ...safeExtra,
  };
  securityLogger.warn(event, "security event");
}
