import { randomUUID } from "node:crypto";

export interface AuditRecord {
  id: string;
  actorId: string;
  actorRole: string;
  action: string;
  /** Stable identifier of the target domain record when known. */
  targetRecordId?: string;
  /** Reference to the relevant change, e.g. document revision or event id. */
  changeReference?: string;
  timestamp: Date;
  metadata?: Record<string, unknown>;
}

export type AuditInput = Omit<AuditRecord, "id" | "timestamp">;

export interface AuditStore {
  append(record: AuditRecord): void | Promise<void>;
}

export class InMemoryAuditStore implements AuditStore {
  readonly records: AuditRecord[] = [];

  append(record: AuditRecord): void {
    this.records.push(record);
  }
}

export class AuditRecorder {
  constructor(private readonly store: AuditStore) {}

  async record(input: AuditInput): Promise<AuditRecord> {
    const record: AuditRecord = {
      ...input,
      id: randomUUID(),
      timestamp: new Date(),
    };
    await this.store.append(record);
    return record;
  }
}
