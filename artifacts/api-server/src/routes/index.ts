import { Router, type IRouter } from "express";
import healthRouter from "./health";
import conventionsRouter from "./conventions";
import authRouter from "./auth";
import adminRouter from "./admin";
import storageRouter from "./storage";
import notificationsRouter from "./notifications";
import operationsRouter from "./operations";
import overviewRouter from "./overview";
import assistantRouter from "./assistant";
import { sessionMiddleware } from "../lib/auth";

const router: IRouter = Router();

router.use(healthRouter);
router.use(authRouter);
router.use(sessionMiddleware);
router.use(storageRouter);
router.use(notificationsRouter);
router.use(operationsRouter);
router.use(overviewRouter);
router.use(assistantRouter);
router.use(conventionsRouter);
router.use(adminRouter);

export default router;
