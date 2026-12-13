import { Router } from "express";
import { searchAdminEvents } from "../controllers/event-controller.js";
import { authenticate, requireAdmin } from "../middleware/authenticate.js";
import { verifyTicket } from "../controllers/ticket-verification-controller.js";

export const adminRoutes = Router();
adminRoutes.use(authenticate, requireAdmin);
adminRoutes.get("/events", searchAdminEvents);
adminRoutes.post("/verify-ticket", verifyTicket);
