import { Router } from "express";
import rateLimit from "express-rate-limit";
import { generateProjectPlan, generateTaskDescription } from "../controllers/aiController.js";
import requireAuth from "../middleware/authMiddleware.js";
import { authorize } from "../middleware/authorize.js";
import csrfProtect from "../middleware/csrfProtect.js";
import validate from "../middleware/validate.js";
import { taskDescriptionSchema } from "../validators/schemas.js";
import { projectPlanRequestSchema } from "../validators/schemas.js";
import { pdfUpload } from "../middleware/uploadMiddleware.js";
import { logSecurityEvent } from "../services/securityLog.js";

const router = Router();
const aiLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: true,
  legacyHeaders: false,
  handler: (req, res) => {
    logSecurityEvent("rate_limit", req);
    res.status(429).json({ message: "Too many AI requests. Try again later." });
  },
});

router.post(
  "/task-description",
  requireAuth,
  authorize("ai:use"),
  csrfProtect,
  aiLimiter,
  validate(taskDescriptionSchema),
  generateTaskDescription
);

router.post(
  "/project-plan",
  requireAuth,
  authorize("ai:use"),
  csrfProtect,
  aiLimiter,
  pdfUpload.single("syllabus"),
  validate(projectPlanRequestSchema),
  generateProjectPlan
);

export default router;
