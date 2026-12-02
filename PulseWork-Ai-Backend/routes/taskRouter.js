import { Router } from "express";
import { listTasks, createTask, updateTask, deleteTask } from "../controllers/taskController.js";
import validate from "../middleware/validate.js";
import requireAuth from "../middleware/authMiddleware.js";
import { taskSchema, taskUpdateSchema } from "../validators/schemas.js";

const router = Router();
router.use(requireAuth); // every task route needs login

router.get("/", listTasks);
router.post("/", validate(taskSchema), createTask);
router.patch("/:id", validate(taskUpdateSchema), updateTask);
router.delete("/:id", deleteTask);

export default router;
