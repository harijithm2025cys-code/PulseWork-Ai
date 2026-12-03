import { Router } from "express";
import rateLimit from "express-rate-limit";
import { register, login, logout, me, updateProfilePhoto } from "../controllers/authController.js";
import validate from "../middleware/validate.js";
import requireAuth from "../middleware/authMiddleware.js";
import { imageUpload } from "../middleware/uploadMiddleware.js";
import { registerSchema, loginSchema } from "../validators/schemas.js";
import { logSecurityEvent } from "../services/securityLog.js";
import csrfProtect from "../middleware/csrfProtect.js";

const router = Router();

const createLimiter = () => rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  skipSuccessfulRequests: true,
  standardHeaders: true,
  legacyHeaders: false,
  handler: (req, res) => {
    logSecurityEvent("rate_limit", req);
    res.status(429).json({ message: "Too many attempts. Try again later." });
  },
});

const registerLimiter = createLimiter();
const loginLimiter = createLimiter();

router.post("/register", registerLimiter, validate(registerSchema), register);
router.post("/login", loginLimiter, validate(loginSchema), login);
router.post("/logout", requireAuth, csrfProtect, logout);
router.get("/me", requireAuth, me);
router.put("/profile-photo", requireAuth, csrfProtect, imageUpload.single("image"), updateProfilePhoto);

export default router;
