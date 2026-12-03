import { Router } from "express";
import * as problemsController from "./controller.js";

const router = Router();

router.get("/", problemsController.list);
router.get("/tags", problemsController.tags);
router.get("/languages", problemsController.languages);
router.get("/:slug", problemsController.getBySlug);

export default router;
