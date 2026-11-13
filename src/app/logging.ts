export type LogLevel = "debug" | "info" | "warn" | "error";

export interface Logger {
  debug(message: string, meta?: Record<string, unknown>): void;
  info(message: string, meta?: Record<string, unknown>): void;
  warn(message: string, meta?: Record<string, unknown>): void;
  error(message: string, meta?: Record<string, unknown>): void;
}

/** Structured JSON log line for later observability and diagnostics. */
export function createLogger(name: string, write: (line: string) => void = process.stdout.write.bind(process.stdout)): Logger {
  const emit = (level: LogLevel, message: string, meta?: Record<string, unknown>) => {
    write(`${JSON.stringify({ timestamp: new Date().toISOString(), level, name, message, ...(meta ?? {}) })}\n`);
  };
  return {
    debug: (message, meta) => emit("debug", message, meta),
    info: (message, meta) => emit("info", message, meta),
    warn: (message, meta) => emit("warn", message, meta),
    error: (message, meta) => emit("error", message, meta),
  };
}
