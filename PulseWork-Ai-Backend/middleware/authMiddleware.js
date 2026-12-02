import jwt from "jsonwebtoken";

// Put this before any route that needs a logged-in user
export default function requireAuth(req, res, next) {
  const header = req.headers.authorization || "";
  const token = header.startsWith("Bearer ") ? header.slice(7) : null;
  if (!token) return res.status(401).json({ message: "Please log in first" });

  try {
    const payload = jwt.verify(token, process.env.JWT_SECRET);
    if (!payload.id || !["user", "admin"].includes(payload.role)) {
      return res.status(401).json({ message: "Your session is invalid. Please log in again" });
    }
    req.user = { id: payload.id, role: payload.role };
  } catch {
    return res.status(401).json({ message: "Your session has expired. Please log in again" });
  }
  next();
}
