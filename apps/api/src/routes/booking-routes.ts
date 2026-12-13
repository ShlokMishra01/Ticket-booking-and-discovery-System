import { Router } from "express";
import { cancelBooking, myBookings } from "../controllers/booking-controller.js";
import { authenticate } from "../middleware/authenticate.js";

export const bookingRoutes = Router();
bookingRoutes.use(authenticate);
bookingRoutes.get("/me", myBookings);
bookingRoutes.post("/:id/cancel", cancelBooking);
