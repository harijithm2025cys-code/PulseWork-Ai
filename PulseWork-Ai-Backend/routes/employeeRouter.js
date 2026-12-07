import { Router } from "express";
import { listEmployees, getEmployee, createEmployee, updateEmployee, deleteEmployee } from "../controllers/employeeController.js";
import validate from "../middleware/validate.js";
import requireAuth from "../middleware/authMiddleware.js";
import { authorize } from "../middleware/authorize.js";
import { employeeSchema, employeeUpdateSchema } from "../validators/schemas.js";

const router = Router();

router.get("/", requireAuth, authorize("employee:read"), listEmployees);
router.get("/:id", requireAuth, authorize("employee:read"), getEmployee);
router.post("/", requireAuth, authorize("employee:write"), validate(employeeSchema), createEmployee);
router.patch("/:id", requireAuth, authorize("employee:write"), validate(employeeUpdateSchema), updateEmployee);
router.delete("/:id", requireAuth, authorize("employee:write"), deleteEmployee);

export default router;
