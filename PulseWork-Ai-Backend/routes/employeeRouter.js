import { Router } from "express";
import { listEmployees, getEmployee, createEmployee, updateEmployee, deleteEmployee } from "../controllers/employeeController.js";
import validate from "../middleware/validate.js";
import requireAuth from "../middleware/authMiddleware.js";
import { authorize } from "../middleware/authorize.js";
import csrfProtect from "../middleware/csrfProtect.js";
import { employeeSchema, employeeUpdateSchema } from "../validators/schemas.js";

const router = Router();

router.get("/", requireAuth, authorize("employee:read"), listEmployees);
router.get("/:id", requireAuth, authorize("employee:read"), getEmployee);
router.post("/", requireAuth, authorize("employee:write"), csrfProtect, validate(employeeSchema), createEmployee);
router.patch("/:id", requireAuth, authorize("employee:write"), csrfProtect, validate(employeeUpdateSchema), updateEmployee);
router.delete("/:id", requireAuth, authorize("employee:write"), csrfProtect, deleteEmployee);

export default router;
