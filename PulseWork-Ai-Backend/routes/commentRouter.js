import { Router } from "express";
import { createTaskComment, listTaskActivity, listTaskComments } from "../controllers/commentController.js";
import { authorize } from "../middleware/authorize.js";
import requireAuth from "../middleware/authMiddleware.js";
import validate from "../middleware/validate.js";
import { commentSchema } from "../validators/schemas.js";

const router = Router();
router.use(requireAuth, authorize("task:read"));
router.get("/:taskId/comments", listTaskComments);
router.get("/:taskId/activity", listTaskActivity);
router.post("/:taskId/comments", authorize("task:write"), validate(commentSchema), createTaskComment);

export default router;
