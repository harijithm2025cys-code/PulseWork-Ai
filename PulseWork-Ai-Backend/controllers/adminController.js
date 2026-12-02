import User from "../model/User.js";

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
    const adminCount = await User.countDocuments({ role: "admin" });
    if (adminCount <= 1) {
      return res.status(409).json({ message: "At least one admin account must remain" });
    }
  }

  user.role = req.body.role;
  await user.save();
  res.json({ user });
}
