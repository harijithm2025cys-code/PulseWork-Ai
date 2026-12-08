import { logSecurityEvent } from "../services/securityLog.js";
import { logger } from "../config/logger.js";

export const notFound = (req, res) => res.status(404).json({ message: `Route not found: ${req.method} ${req.originalUrl}` });

// One place that turns every error into a clean JSON answer
export const errorHandler = (err, req, res, _next) => {
  let status = err.status || 500;
  let message = err.message || "Something went wrong";

  if (err.name === "CastError") { status = 400; message = "Invalid id"; }
  else if (err.name === "ValidationError") { status = 400; message = Object.values(err.errors).map((e) => e.message).join(", "); }
  else if (err.code === 11000) { status = 409; message = "That value is already in use"; }
  else if (err.name === "MulterError") { status = 400; message = err.code === "LIMIT_FILE_SIZE" ? "File is too large (max 5 MB)" : err.message; }
  else if (err.type === "entity.parse.failed") { status = 400; message = "Invalid JSON"; }
  else if (err.message === "Not allowed by CORS") status = 403;

  if (status === 403) logSecurityEvent("forbidden", req);
  if (status >= 500) {
    logger.error({
      err,
      requestId: req.id,
      method: req.method,
      path: (req.originalUrl || req.path || "").split("?")[0],
      ...(req.user?.id && { userId: req.user.id }),
    }, "request failed");
    if (status === 500) message = "Server error";
  }
  const body = { message };
  if (err.code === "verification_email_delivery_failed") body.code = err.code;
  res.status(status).json(body);
};
