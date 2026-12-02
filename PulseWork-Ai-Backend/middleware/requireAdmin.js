import User from "../model/User.js";

export default async function requireAdmin(req, res, next) {
  if (req.user?.role !== "admin") {
    return res.status(403).json({ message: "Admin access is required" });
  }

  const user = await User.findById(req.user.id).select("role");
  if (!user) return res.status(401).json({ message: "Account not found" });
  if (user.role !== "admin") {
    return res.status(403).json({ message: "Admin access is required" });
  }

  next();
}
