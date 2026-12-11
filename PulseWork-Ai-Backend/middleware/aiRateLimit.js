import rateLimit, { ipKeyGenerator } from "express-rate-limit";
import { logSecurityEvent } from "../services/securityLog.js";
import { createRateLimitStore } from "../services/rateLimitStore.js";

export const aiLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req) => (req.user?.id ? `user:${req.user.id}` : ipKeyGenerator(req.ip)),
  store: createRateLimitStore("ai"),
  handler: (req, res) => {
    logSecurityEvent("rate_limit", req);
    res.status(429).json({ message: "Too many AI requests. Try again later." });
  },
});
