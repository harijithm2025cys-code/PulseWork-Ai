import { Router } from "express";
import { listUsers, updateUserRole } from "../controllers/adminController.js";
import requireAuth from "../middleware/authMiddleware.js";
import requireAdmin from "../middleware/requireAdmin.js";
import validate from "../middleware/validate.js";
import { userRoleSchema } from "../validators/schemas.js";

const router = Router();
router.use(requireAuth, requireAdmin);

router.get("/users", listUsers);
router.patch("/users/:id/role", validate(userRoleSchema), updateUserRole);

export default router;
