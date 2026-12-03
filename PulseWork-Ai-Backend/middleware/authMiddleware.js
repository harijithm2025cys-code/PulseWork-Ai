import jwt from "jsonwebtoken";
import mongoose from "mongoose";
import User from "../model/User.js";
import { logSecurityEvent } from "../services/securityLog.js";

const unauthorized = (req, res) => {
  logSecurityEvent("unauthorized", req);
  return res.status(401).json({ message: "Please log in first" });
};

// Put this before any route that needs a logged-in user
export default async function requireAuth(req, res, next) {
  const token = req.cookies?.token;
  if (!token) return unauthorized(req, res);

  let payload;
  try {
    payload = jwt.verify(token, process.env.JWT_SECRET, { algorithms: ["HS256"] });
    if (
      typeof payload !== "object"
      || typeof payload.sub !== "string"
      || !mongoose.isValidObjectId(payload.sub)
      || !["user", "admin"].includes(payload.role)
    ) {
      return unauthorized(req, res);
    }
  } catch {
    return unauthorized(req, res);
  }

  const user = await User.findById(payload.sub).select("role isActive");
  if (!user || user.isActive === false || !["user", "admin"].includes(user.role)) {
    return unauthorized(req, res);
  }
  req.user = { id: String(payload.sub), role: user.role };
  next();
}
