import { Router } from "express";
import { uploadFile, listFiles, downloadFile, deleteFile } from "../controllers/uploadController.js";
import upload from "../middleware/uploadMiddleware.js";
import requireAuth from "../middleware/authMiddleware.js";

const router = Router();
router.use(requireAuth);

router.get("/", listFiles);
router.post("/", upload, uploadFile);
router.get("/:id/download", downloadFile);
router.delete("/:id", deleteFile);

export default router;
