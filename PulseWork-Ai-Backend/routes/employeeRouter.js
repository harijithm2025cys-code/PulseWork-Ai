import { Router } from "express";
import { listEmployees, createEmployee, updateEmployee, deleteEmployee } from "../controllers/employeeController.js";
import validate from "../middleware/validate.js";
import requireAuth from "../middleware/authMiddleware.js";
import requireAdmin from "../middleware/requireAdmin.js";
import { employeeSchema, employeeUpdateSchema } from "../validators/schemas.js";

const router = Router();
router.use(requireAuth);

router.get("/", listEmployees);
router.post("/", requireAdmin, validate(employeeSchema), createEmployee);
router.patch("/:id", requireAdmin, validate(employeeUpdateSchema), updateEmployee);
router.delete("/:id", requireAdmin, deleteEmployee);

export default router;
