import { Router, type IRouter } from "express";
import healthRouter from "./health";
import whatsappRouter from "./whatsapp";
import openaiRouter from "./openai";
import accessRequestsRouter from "./access-requests";
import { requireDashboardAccess } from "../middlewares/require-owner";
import { GetCurrentOwnerResponse } from "@workspace/api-zod";

const router: IRouter = Router();

router.use(healthRouter);
router.get("/auth/me", requireDashboardAccess, (_req, res) => {
  res.json(
    GetCurrentOwnerResponse.parse({
      email: res.locals.currentUserEmail,
      isOwner: res.locals.isOwner,
    }),
  );
});
router.use(accessRequestsRouter);
router.use(requireDashboardAccess);
router.use(whatsappRouter);
router.use(openaiRouter);

export default router;
