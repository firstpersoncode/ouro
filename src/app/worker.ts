import { createLogger, type Logger } from "./logging.js";

export interface WorkerOptions {
  /** Poll interval for later outbox and background work. */
  intervalMs?: number;
  logger?: Logger;
}

export interface WorkerHandle {
  stop(): void;
}

export function startWorker(options: WorkerOptions = {}): WorkerHandle {
  const logger = options.logger ?? createLogger("worker");
  const intervalMs = options.intervalMs ?? 1000;
  logger.info("worker started", { intervalMs });
  let stopped = false;
  const interval = setInterval(() => {
    if (stopped) return;
    // Placeholder for durable outbox and background processing.
    logger.info("worker tick", {});
  }, intervalMs);
  return {
    stop: () => {
      if (stopped) return;
      stopped = true;
      clearInterval(interval);
      logger.info("worker stopped", {});
    },
  };
}

if (process.argv[1]?.endsWith("app/worker.js")) {
  const worker = startWorker({ intervalMs: 1000 });
  const shutdown = () => {
    worker.stop();
    process.exit(0);
  };
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}
