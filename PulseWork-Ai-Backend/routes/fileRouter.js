import { Router } from "express";
import {
  deleteTenantFile,
  downloadTenantFile,
  listTenantFiles,
  uploadAndIndexDocument,
} from "../controllers/fileController.js";
import { pdfUpload } from "../middleware/uploadMiddleware.js";
import requireAuth from "../middleware/authMiddleware.js";
import { authorize } from "../middleware/authorize.js";
import { aiLimiter } from "../middleware/aiRateLimit.js";
import aiUsageQuota from "../middleware/aiUsageQuota.js";

const router = Router();
router.use(requireAuth, authorize("upload:write"));

router.get("/", listTenantFiles);
router.post(
  "/upload",
  authorize("ai:use"),
  aiLimiter,
  pdfUpload.single("file"),
  aiUsageQuota("document-index"),
  uploadAndIndexDocument
);
router.get("/:id/download", downloadTenantFile);
router.delete("/:id", deleteTenantFile);

export default router;
