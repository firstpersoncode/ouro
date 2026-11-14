#!/usr/bin/env node
import { parseArgs } from "node:util";
import { runSetup } from "./setup.js";

const HELP = `ouro - Ouro setup and lifecycle CLI

Usage:
  ouro setup [--environment local|production] [--config <file>] [--non-interactive]

Initial provisioning (docs/5.Setup.md). Lifecycle commands (status, doctor,
update, backup, restore, integrations) are delivered in later increments.
`;

async function main(): Promise<void> {
  const { positionals, values } = parseArgs({
    args: process.argv.slice(2),
    allowPositionals: true,
    options: {
      environment: { type: "string" },
      config: { type: "string" },
      "non-interactive": { type: "boolean", default: false },
      help: { type: "boolean", short: "h", default: false },
    },
  });
  const command = positionals[0];
  if (values.help || !command) {
    console.log(HELP);
    return;
  }
  if (command !== "setup") {
    console.error(`Unknown command: ${command}\n\n${HELP}`);
    process.exitCode = 1;
    return;
  }
  if (values.environment && values.environment !== "local" && values.environment !== "production") {
    throw new Error("--environment must be local or production");
  }
  if (!values["non-interactive"] && !process.stdin.isTTY) {
    throw new Error("Interactive setup requires a terminal. Use --non-interactive with --config for automation.");
  }
  await runSetup({
    environment: values.environment as "local" | "production" | undefined,
    config: values.config,
    nonInteractive: values["non-interactive"] === true,
  });
}

main().catch((error: unknown) => {
  console.error(`ERROR: ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
});
