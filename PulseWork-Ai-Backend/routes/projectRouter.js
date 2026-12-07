import { Router } from "express";
import {
  createProject,
  getProject,
  getProjectInsights,
  listProjects,
  saveProjectTasks,
} from "../controllers/projectController.js";
import requireAuth from "../middleware/authMiddleware.js";
import { authorize } from "../middleware/authorize.js";
import validate from "../middleware/validate.js";
import { projectBulkTasksSchema, projectCreateSchema } from "../validators/schemas.js";

const router = Router();
router.use(requireAuth, authorize("task:read"));
router.get("/", listProjects);
router.get("/:id", getProject);
router.get("/:id/insights", getProjectInsights);
router.post("/", authorize("task:write"), validate(projectCreateSchema), createProject);
router.post("/:id/tasks/bulk", authorize("task:write"), validate(projectBulkTasksSchema), saveProjectTasks);

export default router;
