import { Router } from "express";
import { searchAdminEvents } from "../controllers/event-controller.js";
import { authenticate, requireAdmin } from "../middleware/authenticate.js";
import { verifyTicket } from "../controllers/ticket-verification-controller.js";
import {
  createEventSource,
  deleteEventSource,
  getAdminAnalytics,
  listEventSources,
  syncAllEventSourcesNow,
  syncEventSourceNow,
  updateEventSource,
} from "../controllers/discovery-controller.js";
import { getLlmStatus, listSubmissions, moderateSubmission } from "../controllers/features-controller.js";

export const adminRoutes = Router();
adminRoutes.use(authenticate, requireAdmin);
adminRoutes.get("/events", searchAdminEvents);
adminRoutes.get("/analytics", getAdminAnalytics);
adminRoutes.get("/llm-status", getLlmStatus);
adminRoutes.get("/submissions", listSubmissions);
adminRoutes.post("/submissions/:id/moderate", moderateSubmission);
adminRoutes.get("/sources", listEventSources);
adminRoutes.post("/sources", createEventSource);
adminRoutes.post("/sources/sync-all", syncAllEventSourcesNow);
adminRoutes.patch("/sources/:id", updateEventSource);
adminRoutes.delete("/sources/:id", deleteEventSource);
adminRoutes.post("/sources/:id/sync", syncEventSourceNow);
adminRoutes.post("/verify-ticket", verifyTicket);
