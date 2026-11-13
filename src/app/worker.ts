import { createLogger, type Logger } from "./logging.js";
import { processOutbox, type OutboxHandler, type OutboxStore } from "./outbox.js";

export interface WorkerOptions {
  /** Poll interval for later outbox and background work. */
  intervalMs?: number;
  logger?: Logger;
  outboxStore?: OutboxStore;
  outboxHandler?: OutboxHandler;
  outboxBatchSize?: number;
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
    if (options.outboxStore && options.outboxHandler) {
      void processOutbox(options.outboxStore, options.outboxHandler, {
        batchSize: options.outboxBatchSize,
      }).catch((error: unknown) => {
        logger.error("outbox processing failed", {
          error: error instanceof Error ? error.message : String(error),
        });
      });
    }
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
