import { Router } from "express";
import { listTasks, getTask, downloadTaskImage, createTask, updateTask, deleteTask } from "../controllers/taskController.js";
import validate from "../middleware/validate.js";
import requireAuth from "../middleware/authMiddleware.js";
import { authorize } from "../middleware/authorize.js";
import { imageUpload } from "../middleware/uploadMiddleware.js";
import validateQuery from "../middleware/validateQuery.js";
import { taskSchema, taskUpdateSchema, tasksQuerySchema } from "../validators/schemas.js";

const router = Router();

router.get("/", requireAuth, authorize("task:read"), validateQuery(tasksQuerySchema), listTasks);
router.get("/:id", requireAuth, authorize("task:read"), getTask);
router.get("/:id/image", requireAuth, authorize("task:read"), downloadTaskImage);
router.post("/", requireAuth, authorize("task:write"), imageUpload.single("image"), validate(taskSchema), createTask);
router.patch("/:id", requireAuth, authorize("task:write"), validate(taskUpdateSchema), updateTask);
router.delete("/:id", requireAuth, authorize("task:delete"), deleteTask);

export default router;
