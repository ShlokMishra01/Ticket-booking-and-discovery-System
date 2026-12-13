import { app } from "./app.js";
import { env } from "./config/env.js";
import { prisma } from "./db/prisma.js";
import { startIngestionScheduler } from "./services/ingestion-scheduler.js";

const stopScheduler = startIngestionScheduler();
const server = app.listen(env.PORT, () => {
  console.info(`TICKORA API listening on port ${env.PORT}.`);
});

async function shutdown() {
  stopScheduler();
  server.close();
  await prisma.$disconnect();
}

process.on("SIGINT", () => void shutdown());
process.on("SIGTERM", () => void shutdown());
