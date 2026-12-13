import { Router } from "express";
import { addSeats, createEvent, deleteEvent, getEvent, searchEvents, updateEvent } from "../controllers/event-controller.js";
import { bookTickets } from "../controllers/booking-controller.js";
import { authenticate, requireAdmin } from "../middleware/authenticate.js";

export const eventRoutes = Router();
eventRoutes.get("/", searchEvents);
eventRoutes.get("/search", searchEvents);
eventRoutes.post("/", authenticate, requireAdmin, createEvent);
eventRoutes.put("/:id", authenticate, requireAdmin, updateEvent);
eventRoutes.delete("/:id", authenticate, requireAdmin, deleteEvent);
eventRoutes.post("/:id/add-seats", authenticate, requireAdmin, addSeats);
eventRoutes.post("/:id/book", authenticate, bookTickets);
eventRoutes.get("/:id", getEvent);
