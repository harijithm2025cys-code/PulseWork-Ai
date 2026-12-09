import { randomUUID } from "node:crypto";
import { logger } from "../config/logger.js";

const requestIdPattern = /^[A-Za-z0-9._-]{1,128}$/;

export default function requestLogger(req, res, next) {
  const forwardedId = req.headers["x-request-id"];
  const requestId = typeof forwardedId === "string" && requestIdPattern.test(forwardedId)
    ? forwardedId
    : randomUUID();
  req.id = requestId;
  res.setHeader("X-Request-Id", requestId);

  const path = (req.originalUrl || req.url || "").split("?")[0];
  if (path === "/health" || path === "/api/health") {
    return next();
  }

  const startTime = Date.now();
  res.on("finish", () => {
    const logData = {
      requestId,
      method: req.method,
      path,
      statusCode: res.statusCode,
      durationMs: Date.now() - startTime,
      ...(req.user?.id && { userId: req.user.id }),
    };

    if (res.statusCode >= 500) {
      logger.error("HTTP request failed", logData);
    } else if (res.statusCode >= 400) {
      logger.warn("HTTP client error", logData);
    } else {
      logger.info("HTTP request completed", logData);
    }
  });

  next();
}
