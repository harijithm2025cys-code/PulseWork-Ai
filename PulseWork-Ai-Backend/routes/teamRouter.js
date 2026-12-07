import { Router } from "express";
import {
  addTeamMember,
  createTeam,
  getTeam,
  getTeamInsights,
  listTeams,
  removeTeamMember,
  suggestTeamAssignees,
  updateTeam,
} from "../controllers/teamController.js";
import requireAuth from "../middleware/authMiddleware.js";
import { authorize } from "../middleware/authorize.js";
import validate from "../middleware/validate.js";
import {
  suggestAssigneeSchema,
  teamCreateSchema,
  teamMemberSchema,
  teamUpdateSchema,
} from "../validators/schemas.js";

const router = Router();
router.use(requireAuth, authorize("task:read"));
router.get("/", listTeams);
router.get("/:id/insights", getTeamInsights);
router.get("/:id", getTeam);
router.post("/assignee-suggestions", authorize("ai:use"), validate(suggestAssigneeSchema), suggestTeamAssignees);
router.post("/", authorize("user:manage"), validate(teamCreateSchema), createTeam);
router.patch("/:id", validate(teamUpdateSchema), updateTeam);
router.post("/:id/members", validate(teamMemberSchema), addTeamMember);
router.delete("/:id/members/:userId", removeTeamMember);

export default router;
