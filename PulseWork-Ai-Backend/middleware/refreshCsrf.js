import { verifyDoubleSubmitCsrf } from "../services/authCookies.js";

export default function requireRefreshCsrf(req, res, next) {
  if (!verifyDoubleSubmitCsrf(req)) {
    return res.status(403).json({ message: "Refresh request failed CSRF validation" });
  }
  next();
}
