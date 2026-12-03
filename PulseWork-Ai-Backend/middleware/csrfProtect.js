import { timingSafeEqual } from "node:crypto";
import { logSecurityEvent } from "../services/securityLog.js";

const stateChangingMethods = new Set(["POST", "PUT", "PATCH", "DELETE"]);
const allowedOrigins = () =>
  new Set((process.env.CORS_ORIGINS || "")
    .split(",")
    .map((origin) => origin.trim())
    .filter(Boolean));

export default function csrfProtect(req, res, next) {
  if (!stateChangingMethods.has(req.method)) return next();

  const origin = req.get("Origin");
  if (origin && !allowedOrigins().has(origin)) {
    logSecurityEvent("csrf_failure", req, { reason: "origin" });
    return res.status(403).json({ message: "Invalid request origin" });
  }

  const cookie = req.cookies?.csrfToken;
  const header = req.get("x-csrf-token");
  if (typeof cookie !== "string" || typeof header !== "string") {
    logSecurityEvent("csrf_failure", req, { reason: "token_missing" });
    return res.status(403).json({ message: "CSRF token is required" });
  }

  const cookieBuffer = Buffer.from(cookie);
  const headerBuffer = Buffer.from(header);
  if (cookieBuffer.length !== headerBuffer.length || !timingSafeEqual(cookieBuffer, headerBuffer)) {
    logSecurityEvent("csrf_failure", req, { reason: "token_mismatch" });
    return res.status(403).json({ message: "Invalid CSRF token" });
  }
  next();
}
