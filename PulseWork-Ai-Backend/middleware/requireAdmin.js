import User from "../model/User.js";
import { logSecurityEvent } from "../services/securityLog.js";

const forbidden = (req, res) => {
  logSecurityEvent("forbidden", req);
  return res.status(403).json({ message: "Admin access is required" });
};

export default async function requireAdmin(req, res, next) {
  if (req.user?.role !== "admin") {
    return forbidden(req, res);
  }

  const user = await User.findById(req.user.id).select("role");
  if (!user) {
    logSecurityEvent("unauthorized", req);
    return res.status(401).json({ message: "Account not found" });
  }
  if (user.role !== "admin") {
    return forbidden(req, res);
  }

  next();
}
