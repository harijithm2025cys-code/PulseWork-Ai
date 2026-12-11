import { Router } from "express";
import { askDocument } from "../controllers/documentQAController.js";
import requireAuth from "../middleware/authMiddleware.js";
import { authorize } from "../middleware/authorize.js";
import { aiLimiter } from "../middleware/aiRateLimit.js";
import validate from "../middleware/validate.js";
import { documentQaSchema } from "../validators/schemas.js";
import aiUsageQuota from "../middleware/aiUsageQuota.js";

const router = Router();

router.post(
  "/ask",
  requireAuth,
  authorize("ai:use"),
  aiLimiter,
  validate(documentQaSchema),
  aiUsageQuota("document-qa"),
  askDocument
);

export default router;
