import { Router } from "express";
import * as usersController from "./controller.js";
import { requireAuth } from "../../middleware/auth.js";

const router = Router();

router.get("/me/submissions", requireAuth, usersController.submissionHistory);
router.get("/me/activity", requireAuth, usersController.submissionActivity);
router.get("/:username", usersController.getByUsername);

export default router;
