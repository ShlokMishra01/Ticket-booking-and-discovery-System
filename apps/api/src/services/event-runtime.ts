import { PrismaEventRepository } from "../repositories/prisma-event-repository.js";
import { EventService } from "./event-service.js";

export const eventService = new EventService(new PrismaEventRepository());
