import { Router } from "express";
import rateLimit, { ipKeyGenerator } from "express-rate-limit";
import {
  acceptInvitation,
  acceptInvitationForUser,
  forgotPassword,
  login,
  logout,
  me,
  refresh,
  register,
  resendVerificationEmail,
  resetPassword,
  updateProfilePhoto,
  verifyEmail,
} from "../controllers/authController.js";
import validate from "../middleware/validate.js";
import requireAuth from "../middleware/authMiddleware.js";
import { imageUpload } from "../middleware/uploadMiddleware.js";
import {
  acceptInvitationSchema,
  emailOnlySchema,
  invitationAcceptSchema,
  loginSchema,
  oneTimeTokenSchema,
  registerSchema,
  resetPasswordSchema,
} from "../validators/schemas.js";
import { logSecurityEvent } from "../services/securityLog.js";
import requireRefreshCsrf from "../middleware/refreshCsrf.js";
import { createRateLimitStore } from "../services/rateLimitStore.js";

const router = Router();

const createLimiter = (name, skipSuccessfulRequests = true) => rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  skipSuccessfulRequests,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req) => req.user?.id ? `user:${req.user.id}` : ipKeyGenerator(req.ip),
  store: createRateLimitStore(`auth-${name}`),
  handler: (req, res) => {
    logSecurityEvent("rate_limit", req);
    res.status(429).json({ message: "Too many attempts. Try again later." });
  },
});

const registerLimiter = createLimiter("register", false);
const loginLimiter = createLimiter("login");
const recoveryLimiter = createLimiter("recovery", false);
const refreshLimiter = createLimiter("refresh", false);

router.post("/register", registerLimiter, validate(registerSchema), register);
router.post("/login", loginLimiter, validate(loginSchema), login);
router.post("/refresh", refreshLimiter, requireRefreshCsrf, refresh);
router.post("/forgot-password", recoveryLimiter, validate(emailOnlySchema), forgotPassword);
router.post("/reset-password", recoveryLimiter, validate(resetPasswordSchema), resetPassword);
router.post("/verify-email", recoveryLimiter, validate(oneTimeTokenSchema), verifyEmail);
router.post("/verify-email/resend", recoveryLimiter, validate(emailOnlySchema), resendVerificationEmail);
router.post("/invitations/accept", recoveryLimiter, validate(acceptInvitationSchema), acceptInvitation);
router.post("/invitations/accept-existing", requireAuth, recoveryLimiter, validate(invitationAcceptSchema), acceptInvitationForUser);
router.post("/logout", requireAuth, logout);
router.get("/me", requireAuth, me);
router.put("/profile-photo", requireAuth, imageUpload.single("image"), updateProfilePhoto);

export default router;
