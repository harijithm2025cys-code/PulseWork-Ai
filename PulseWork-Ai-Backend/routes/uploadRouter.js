import { Router } from "express";
import { uploadFile, listFiles, downloadFile, deleteFile } from "../controllers/uploadController.js";
import upload from "../middleware/uploadMiddleware.js";
import requireAuth from "../middleware/authMiddleware.js";
import { authorize } from "../middleware/authorize.js";
import csrfProtect from "../middleware/csrfProtect.js";

const router = Router();
router.use(requireAuth, authorize("upload:write"), csrfProtect);

router.get("/", listFiles);
router.post("/", upload, uploadFile);
router.get("/:id/download", downloadFile);
router.delete("/:id", deleteFile);

export default router;
