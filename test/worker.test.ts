import test from "node:test";
import assert from "node:assert/strict";
import { InMemoryOutboxStore } from "../src/app/outbox.js";
import { startWorker } from "../src/app/worker.js";

test("worker skips overlapping outbox ticks", async () => {
  const store = new InMemoryOutboxStore();
  await store.enqueue({ topic: "phase3.overlap", payload: { v: 1 } });

  const infoMessages: string[] = [];
  const logger = {
    info: (msg: string) => {
      infoMessages.push(msg);
    },
    error: () => undefined,
    warn: () => undefined,
    debug: () => undefined,
  } as any;

  let concurrent = 0;
  let maxConcurrent = 0;
  const handler = async () => {
    concurrent += 1;
    maxConcurrent = Math.max(maxConcurrent, concurrent);
    await new Promise((resolve) => setTimeout(resolve, 200));
    concurrent -= 1;
  };

  const handle = startWorker({
    intervalMs: 50,
    logger,
    outboxStore: store,
    outboxHandler: handler,
    outboxBatchSize: 10,
  });

  await new Promise((resolve) => setTimeout(resolve, 350));
  handle.stop();

  assert.ok(
    infoMessages.some((m) => /skipped/i.test(m)),
    `expected a skipped-tick log, got: ${infoMessages.join(", ")}`,
  );
  assert.equal(maxConcurrent, 1, "handler should never run concurrently");
});
