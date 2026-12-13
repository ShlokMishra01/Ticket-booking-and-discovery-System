import { syncAllEnabledSources } from "./event-ingestion-service.js";

const DEFAULT_INTERVAL_MS = 30 * 60 * 1000;
let activeStopper: (() => void) | null = null;

export function startIngestionScheduler() {
  if (process.env.NODE_ENV === "test" || process.env.ENABLE_AUTO_INGESTION === "false") {
    return () => {};
  }
  if (activeStopper) {
    return activeStopper;
  }

  let running = false;
  const runOnce = async () => {
    if (running) return;
    running = true;
    try {
      const summary = await syncAllEnabledSources();
      const totalImported = summary.reduce((sum, item) => sum + (item.imported ?? 0), 0);
      console.info(`[Ingestion] Scheduled sync complete across ${summary.length} sources (${totalImported} upcoming events).`);
    } catch (error) {
      console.warn("[Ingestion] Scheduled sync error:", error instanceof Error ? error.message : error);
    } finally {
      running = false;
    }
  };

  // Run an initial background sync shortly after boot, then every 30 minutes
  const bootTimer = setTimeout(() => { void runOnce(); }, 15_000);
  const interval = setInterval(() => { void runOnce(); }, DEFAULT_INTERVAL_MS);
  bootTimer.unref?.();
  interval.unref?.();

  activeStopper = () => {
    clearTimeout(bootTimer);
    clearInterval(interval);
    activeStopper = null;
  };
  return activeStopper;
}
