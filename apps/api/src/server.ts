import { app } from "./app.js";
import { env, getConfiguredProviders } from "./config/env.js";
import { prisma } from "./db/prisma.js";
import { logger } from "./lib/logger.js";
import { startIngestionScheduler } from "./services/ingestion-scheduler.js";

const stopScheduler = startIngestionScheduler();
const server = app.listen(env.PORT, () => {
  logger.info({ port: env.PORT, activeProviders: getConfiguredProviders() }, "TICKORA API listening");
});

async function shutdown() {
  stopScheduler();
  server.close();
  await prisma.$disconnect();
}

process.on("SIGINT", () => void shutdown());
process.on("SIGTERM", () => void shutdown());
