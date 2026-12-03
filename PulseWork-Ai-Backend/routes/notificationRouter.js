import { Router } from "express";
import { listNotifications, markNotificationRead } from "../controllers/notificationController.js";
import requireAuth from "../middleware/authMiddleware.js";
import { authorize } from "../middleware/authorize.js";
import csrfProtect from "../middleware/csrfProtect.js";

const router = Router();

router.get("/", requireAuth, authorize("task:read"), listNotifications);
router.patch("/:id/read", requireAuth, authorize("task:read"), csrfProtect, markNotificationRead);

export default router;
