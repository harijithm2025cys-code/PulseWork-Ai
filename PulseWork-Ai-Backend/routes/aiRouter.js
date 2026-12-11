import { Router } from "express";
import { generateProjectPlan, generateTaskDescription } from "../controllers/aiController.js";
import requireAuth from "../middleware/authMiddleware.js";
import { authorize } from "../middleware/authorize.js";
import validate from "../middleware/validate.js";
import { taskDescriptionSchema } from "../validators/schemas.js";
import { projectPlanRequestSchema } from "../validators/schemas.js";
import { pdfUpload } from "../middleware/uploadMiddleware.js";
import aiUsageQuota from "../middleware/aiUsageQuota.js";
import { aiLimiter } from "../middleware/aiRateLimit.js";

const router = Router();

router.post(
  "/task-description",
  requireAuth,
  authorize("ai:use"),
  aiLimiter,
  validate(taskDescriptionSchema),
  aiUsageQuota("task-description"),
  generateTaskDescription
);

router.post(
  "/project-plan",
  requireAuth,
  authorize("ai:use"),
  aiLimiter,
  pdfUpload.single("syllabus"),
  validate(projectPlanRequestSchema),
  aiUsageQuota("project-plan"),
  generateProjectPlan
);

export default router;
