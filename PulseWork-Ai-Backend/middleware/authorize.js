import { ROLE_PERMISSIONS } from "../config/permissions.js";
import { logSecurityEvent } from "../services/securityLog.js";
import requireAdmin from "./requireAdmin.js";

const adminOnlyPermissions = new Set(["user:manage", "employee:write"]);

export function authorize(permission) {
  return (req, res, next) => {
    const permissions = ROLE_PERMISSIONS[req.user?.role] ?? [];
    if (!permissions.includes(permission)) {
      logSecurityEvent("forbidden", req);
      return res.status(403).json({ message: "Forbidden" });
    }

    if (adminOnlyPermissions.has(permission)) {
      return requireAdmin(req, res, next);
    }
    next();
  };
}
