import User from "../model/User.js";
import { disconnectUserSockets } from "../services/realtime.js";
import { logger } from "../config/logger.js";

export async function listUsers(_req, res) {
  const users = await User.find().sort({ createdAt: -1 });
  res.json({ users });
}

export async function updateUserRole(req, res) {
  if (req.params.id === req.user.id && req.body.role !== "admin") {
    return res.status(409).json({ message: "Ask another admin to change your role" });
  }

  const user = await User.findById(req.params.id);
  if (!user) return res.status(404).json({ message: "User not found" });

  if (user.role === "admin" && req.body.role === "user") {
    const adminCount = await User.countDocuments({ role: "admin", isActive: { $ne: false } });
    if (adminCount <= 1) {
      return res.status(409).json({ message: "At least one admin account must remain" });
    }
  }

  user.role = req.body.role;
  await user.save();
  disconnectUserSockets(user.id);
  logger.info({ event: "admin_user_role_changed", targetUserId: user.id, role: user.role, userId: req.user.id }, "Admin updated user role");
  res.json({ user });
}

export async function updateUserStatus(req, res) {
  const { isActive } = req.body;
  if (req.params.id === req.user.id && !isActive) {
    return res.status(409).json({ message: "Ask another admin to deactivate your account" });
  }

  const user = await User.findById(req.params.id);
  if (!user) return res.status(404).json({ message: "User not found" });
  if (user.role === "admin" && !isActive) {
    const activeAdminCount = await User.countDocuments({ role: "admin", isActive: { $ne: false } });
    if (activeAdminCount <= 1) {
      return res.status(409).json({ message: "At least one active admin account must remain" });
    }
  }

  user.isActive = isActive;
  await user.save();
  if (!isActive) disconnectUserSockets(user.id);
  logger.info({ event: "admin_user_status_changed", targetUserId: user.id, isActive: user.isActive, userId: req.user.id }, "Admin updated user status");
  res.json({ user });
}
