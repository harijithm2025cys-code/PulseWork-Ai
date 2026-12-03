import { Router } from "express";
import rateLimit from "express-rate-limit";
import { register, login, me, updateProfilePhoto } from "../controllers/authController.js";
import validate from "../middleware/validate.js";
import requireAuth from "../middleware/authMiddleware.js";
import { imageUpload } from "../middleware/uploadMiddleware.js";
import { registerSchema, loginSchema } from "../validators/schemas.js";

const router = Router();

// Max 20 attempts per 15 minutes from one address (slows password guessing)
const limiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 20, standardHeaders: true, legacyHeaders: false, message: { message: "Too many attempts. Try again later." } });

router.post("/register", limiter, validate(registerSchema), register);
router.post("/login", limiter, validate(loginSchema), login);
router.get("/me", requireAuth, me);
router.put("/profile-photo", requireAuth, imageUpload.single("image"), updateProfilePhoto);

export default router;
