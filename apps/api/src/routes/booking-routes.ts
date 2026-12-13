import { Router } from "express";
import { cancelBooking, myBookings } from "../controllers/booking-controller.js";
import { authenticate } from "../middleware/authenticate.js";
import { createDemoPayment } from "../controllers/demo-payment-controller.js";

export const bookingRoutes = Router();
bookingRoutes.use(authenticate);
bookingRoutes.get("/me", myBookings);
bookingRoutes.post("/demo-payments", createDemoPayment);
bookingRoutes.post("/:id/cancel", cancelBooking);
