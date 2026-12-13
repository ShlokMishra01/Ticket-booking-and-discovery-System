import { randomUUID } from "node:crypto";
import cors from "cors";
import express from "express";
import helmet from "helmet";
import { env, getConfiguredProviders } from "./config/env.js";
import { prisma } from "./db/prisma.js";
import { errorHandler } from "./middleware/error-handler.js";
import { authRoutes } from "./routes/auth-routes.js";
import { adminRoutes } from "./routes/admin-routes.js";
import { bookingRoutes } from "./routes/booking-routes.js";
import { eventRoutes } from "./routes/event-routes.js";
import { guideChat } from "./controllers/guide-controller.js";
import { getEventPoster } from "./services/media-service.js";
import { getCityFeedIcs, getCityFeedRss } from "./controllers/features-controller.js";
import { llmRouter } from "./services/llm-router.js";

export const app = express();
app.disable("x-powered-by");
app.use(helmet({ crossOriginResourcePolicy: { policy: "cross-origin" } }));
app.use(cors({ origin: env.CLIENT_ORIGIN, credentials: true, methods: ["GET", "POST", "PUT", "PATCH", "DELETE"], allowedHeaders: ["Content-Type", "Authorization"] }));
app.use(express.json({ limit: "1mb" }));
app.use((req, res, next) => {
  const reqId = req.header("x-request-id") ?? randomUUID();
  res.setHeader("X-Request-Id", reqId);
  next();
});

app.get("/api/health", (_request, response) => response.json({ status: "ok" }));
app.get("/api/health/details", async (_request, response) => {
  let dbOk = true;
  let sourcesEnabled = 0;
  try {
    await prisma.$queryRaw`SELECT 1`;
    sourcesEnabled = await prisma.eventSource.count({ where: { enabled: true } });
  } catch {
    dbOk = false;
  }
  response.json({
    status: dbOk ? "ok" : "degraded",
    db: dbOk,
    ingestion: { sourcesEnabled },
    configuredProviders: getConfiguredProviders(),
    llm: llmRouter.getStatus(),
  });
});
app.post("/api/guide/chat", guideChat);
app.get("/api/media/poster/:eventId", getEventPoster);
app.get("/api/feeds/:city.ics", getCityFeedIcs);
app.get("/api/feeds/:city.xml", getCityFeedRss);
app.use("/api/auth", authRoutes);
app.use("/api/admin", adminRoutes);
app.use("/api/events", eventRoutes);
app.use("/api/bookings", bookingRoutes);
app.use((_request, response) => response.status(404).json({ error: { code: "NOT_FOUND", message: "The requested resource was not found." } }));
app.use(errorHandler);
