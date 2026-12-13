import { PrismaBookingRepository } from "../repositories/prisma-booking-repository.js";
import { BookingService } from "./booking-service.js";
import { CancellationService } from "./cancellation-service.js";
import { BookingHistoryService } from "./booking-history-service.js";

const repository = new PrismaBookingRepository();
export const bookingService = new BookingService(repository);
export const cancellationService = new CancellationService(repository);
export const bookingHistoryService = new BookingHistoryService(repository);
