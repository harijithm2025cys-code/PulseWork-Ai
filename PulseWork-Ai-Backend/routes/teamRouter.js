import { Router } from "express";
import rateLimit from "express-rate-limit";
import {
  addTeamMember,
  createTeam,
  getTeam,
  getTeamInsights,
  inviteTeamMember,
  listTeams,
  removeTeamMember,
  suggestTeamAssignees,
  updateTeam,
} from "../controllers/teamController.js";
import requireAuth from "../middleware/authMiddleware.js";
import { authorize } from "../middleware/authorize.js";
import validate from "../middleware/validate.js";
import aiUsageQuota from "../middleware/aiUsageQuota.js";
import { createRateLimitStore } from "../services/rateLimitStore.js";
import {
  suggestAssigneeSchema,
  teamInvitationSchema,
  teamCreateSchema,
  teamMemberSchema,
  teamUpdateSchema,
} from "../validators/schemas.js";

const router = Router();
const teamInviteLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  limit: 20,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req) => `user:${req.user.id}`,
  store: createRateLimitStore("team-invites"),
});
router.use(requireAuth, authorize("task:read"));
router.get("/", listTeams);
router.get("/:id/insights", getTeamInsights);
router.get("/:id", getTeam);
router.post(
  "/assignee-suggestions",
  authorize("ai:use"),
  validate(suggestAssigneeSchema),
  aiUsageQuota("assignee-suggestions"),
  suggestTeamAssignees
);
router.post("/", authorize("user:manage"), validate(teamCreateSchema), createTeam);
router.patch("/:id", validate(teamUpdateSchema), updateTeam);
router.post("/:id/members", validate(teamMemberSchema), addTeamMember);
router.post("/:id/invitations", teamInviteLimiter, validate(teamInvitationSchema), inviteTeamMember);
router.delete("/:id/members/:userId", removeTeamMember);

export default router;
