import { pgTable, uuid, text, timestamp, jsonb, integer, index, unique } from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";

export const auditEvents = pgTable("audit_events", {
  id: uuid("id").primaryKey(),
  actorId: text("actor_id").notNull(),
  actorRole: text("actor_role").notNull(),
  action: text("action").notNull(),
  targetRecordId: text("target_record_id"),
  changeReference: text("change_reference"),
  occurredAt: timestamp("occurred_at", { withTimezone: true }).notNull(),
  metadata: jsonb("metadata"),
});

export const outboxItems = pgTable(
  "outbox_items",
  {
    id: uuid("id").primaryKey(),
    topic: text("topic").notNull(),
    payload: jsonb("payload").notNull(),
    attempts: integer("attempts").notNull().default(0),
    nextAttemptAt: timestamp("next_attempt_at", { withTimezone: true }).notNull(),
    status: text("status").notNull().default("pending"),
    error: text("error"),
    claimedAt: timestamp("claimed_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => ({
    pendingIdx: index("outbox_items_pending_idx")
      .on(table.nextAttemptAt)
      .where(sql`status = 'pending'`),
  }),
);

export const documents = pgTable("documents", {
  id: uuid("id").primaryKey(),
  parentId: uuid("parent_id").references((): any => documents.id, { onDelete: "cascade" }),
  siblingOrder: integer("sibling_order").notNull().default(0),
  pageType: text("page_type").notNull(),
  title: text("title").notNull(),
  contentBlocks: jsonb("content_blocks").notNull().default([]),
  metadata: jsonb("metadata").notNull().default({}),
  ownerId: text("owner_id").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const documentRevisions = pgTable(
  "document_revisions",
  {
    id: uuid("id").primaryKey(),
    documentId: uuid("document_id").notNull().references(() => documents.id, { onDelete: "cascade" }),
    revision: integer("revision").notNull(),
    contentBlocks: jsonb("content_blocks").notNull().default([]),
    metadata: jsonb("metadata").notNull().default({}),
    actorId: text("actor_id").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => ({
    documentRevisionUnique: unique().on(table.documentId, table.revision),
  }),
);

export const conversations = pgTable("conversations", {
  id: uuid("id").primaryKey(),
  title: text("title").notNull(),
  conversationType: text("conversation_type").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const dashboardSessions = pgTable("dashboard_sessions", {
  id: uuid("id").primaryKey().defaultRandom(),
  tokenHash: text("token_hash").notNull().unique(),
  actorId: text("actor_id").notNull(),
  actorRole: text("actor_role").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  revokedAt: timestamp("revoked_at", { withTimezone: true }),
});

