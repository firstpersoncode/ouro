import { createLogger, type Logger } from "./logging.js";
import { processOutbox, type OutboxHandler, type OutboxStore } from "./outbox.js";
import { connectDatabase } from "../store/migrations.js";
import { PgOutboxStore } from "../store/persistence.js";
import { Client } from "pg";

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
  let processing = false;
  const interval = setInterval(() => {
    if (stopped) return;
    if (options.outboxStore && options.outboxHandler) {
      if (processing) {
        logger.info("worker tick skipped: previous outbox processing still running", {});
      } else {
        processing = true;
        void processOutbox(options.outboxStore, options.outboxHandler, {
          batchSize: options.outboxBatchSize,
        })
          .catch((error: unknown) => {
            logger.error("outbox processing failed", {
              error: error instanceof Error ? error.message : String(error),
            });
          })
          .finally(() => {
            processing = false;
          });
      }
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
  const logger = createLogger("worker");
  const databaseUrl = process.env.DATABASE_URL;
  let client: Client | undefined;
  if (databaseUrl) {
    client = await connectDatabase(databaseUrl);
  }
  const handle = startWorker({
    intervalMs: 1000,
    outboxStore: client ? new PgOutboxStore(client) : undefined,
    outboxHandler: client
      ? async (item) => {
          logger.info("outbox delivered", { topic: item.topic, id: item.id });
        }
      : undefined,
  });
  const shutdown = () => {
    handle.stop();
    void client?.end().catch(() => undefined);
    process.exit(0);
  };
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}
