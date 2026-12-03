import jwt from "jsonwebtoken";
import { logSecurityEvent } from "../services/securityLog.js";

const unauthorized = (req, res) => {
  logSecurityEvent("unauthorized", req);
  return res.status(401).json({ message: "Please log in first" });
};

// Put this before any route that needs a logged-in user
export default function requireAuth(req, res, next) {
  const token = req.cookies?.token;
  if (!token) return unauthorized(req, res);

  try {
    const payload = jwt.verify(token, process.env.JWT_SECRET, { algorithms: ["HS256"] });
    if (typeof payload !== "object" || !payload.sub || !["user", "admin"].includes(payload.role)) {
      return unauthorized(req, res);
    }
    req.user = { id: String(payload.sub), role: payload.role };
  } catch {
    return unauthorized(req, res);
  }
  next();
}
