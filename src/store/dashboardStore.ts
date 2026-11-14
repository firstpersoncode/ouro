import pg from "pg";
import { drizzle } from "drizzle-orm/node-postgres";
import { documents, conversations, migrationHistory } from "./schema.js";
import { sql, desc } from "drizzle-orm";

export interface DashboardStatus {
  database: string;
  documents: number;
  conversations: number;
  migrations: number;
}

export interface DashboardDocument {
  id: string;
  title: string;
  pageType: string;
  updatedAt: string | null;
}

export interface DashboardConversation {
  id: string;
  title: string;
  conversationType: string;
  updatedAt: string | null;
}

export interface DashboardStore {
  status(): Promise<DashboardStatus>;
  listDocuments(): Promise<DashboardDocument[]>;
  listConversations(): Promise<DashboardConversation[]>;
}

export function createMemoryDashboardStore(): DashboardStore {
  return {
    async status() {
      return { database: "not-configured", documents: 0, conversations: 0, migrations: 0 };
    },
    async listDocuments() {
      return [];
    },
    async listConversations() {
      return [];
    },
  };
}

export function createPgDashboardStore(client: pg.ClientBase): DashboardStore {
  const db: any = drizzle(client as unknown as pg.Client);
  return {
    async status() {
      const docCount = await db.select({ count: sql<number>`count(*)::int` }).from(documents);
      const convCount = await db.select({ count: sql<number>`count(*)::int` }).from(conversations);
      const migCount = await db.select({ count: sql<number>`count(*)::int` }).from(migrationHistory);
      return {
        database: "ready",
        documents: Number(docCount[0]?.count ?? 0),
        conversations: Number(convCount[0]?.count ?? 0),
        migrations: Number(migCount[0]?.count ?? 0),
      };
    },
    async listDocuments() {
      const rows = await db
        .select({ id: documents.id, title: documents.title, pageType: documents.pageType, updatedAt: documents.updatedAt })
        .from(documents)
        .orderBy(desc(documents.updatedAt))
        .limit(100);
      return rows.map((row: any) => ({
        id: row.id,
        title: row.title,
        pageType: row.pageType,
        updatedAt: row.updatedAt ? new Date(row.updatedAt).toISOString() : null,
      }));
    },
    async listConversations() {
      const rows = await db
        .select({ id: conversations.id, title: conversations.title, conversationType: conversations.conversationType, updatedAt: conversations.updatedAt })
        .from(conversations)
        .orderBy(desc(conversations.updatedAt))
        .limit(100);
      return rows.map((row: any) => ({
        id: row.id,
        title: row.title,
        conversationType: row.conversationType,
        updatedAt: row.updatedAt ? new Date(row.updatedAt).toISOString() : null,
      }));
    },
  };
}
