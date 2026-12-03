import { Router } from "express";
import { listTasks, createTask, updateTask, deleteTask } from "../controllers/taskController.js";
import validate from "../middleware/validate.js";
import requireAuth from "../middleware/authMiddleware.js";
import { authorize } from "../middleware/authorize.js";
import csrfProtect from "../middleware/csrfProtect.js";
import { imageUpload } from "../middleware/uploadMiddleware.js";
import { taskSchema, taskUpdateSchema } from "../validators/schemas.js";

const router = Router();

router.get("/", requireAuth, authorize("task:read"), listTasks);
router.post("/", requireAuth, authorize("task:write"), csrfProtect, imageUpload.single("image"), validate(taskSchema), createTask);
router.patch("/:id", requireAuth, authorize("task:write"), csrfProtect, validate(taskUpdateSchema), updateTask);
router.delete("/:id", requireAuth, authorize("task:delete"), csrfProtect, deleteTask);

export default router;
