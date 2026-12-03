import { Router } from "express";
import { listUsers, updateUserRole, updateUserStatus } from "../controllers/adminController.js";
import requireAuth from "../middleware/authMiddleware.js";
import { authorize } from "../middleware/authorize.js";
import csrfProtect from "../middleware/csrfProtect.js";
import validate from "../middleware/validate.js";
import { userRoleSchema, userStatusSchema } from "../validators/schemas.js";

const router = Router();
router.use(requireAuth, authorize("user:manage"), csrfProtect);

router.get("/users", listUsers);
router.patch("/users/:id/role", validate(userRoleSchema), updateUserRole);
router.patch("/users/:id/status", validate(userStatusSchema), updateUserStatus);

export default router;
