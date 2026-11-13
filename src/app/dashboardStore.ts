import pg from "pg";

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
  return {
    async status() {
      const result = await client.query<{
        documents: number;
        conversations: number;
        migrations: number;
      }>(`
        SELECT
          (SELECT count(*)::int FROM documents) AS documents,
          (SELECT count(*)::int FROM conversations) AS conversations,
          (SELECT count(*)::int FROM migration_history) AS migrations
      `);
      return {
        database: "ready",
        documents: result.rows[0]?.documents ?? 0,
        conversations: result.rows[0]?.conversations ?? 0,
        migrations: result.rows[0]?.migrations ?? 0,
      };
    },
    async listDocuments() {
      const result = await client.query<{
        id: string;
        title: string;
        page_type: string;
        updated_at: string | null;
      }>(`
        SELECT id, title, page_type, updated_at
        FROM documents
        ORDER BY updated_at DESC
        LIMIT 100
      `);
      return result.rows.map((row) => ({
        id: row.id,
        title: row.title,
        pageType: row.page_type,
        updatedAt: row.updated_at,
      }));
    },
    async listConversations() {
      const result = await client.query<{
        id: string;
        title: string;
        conversation_type: string;
        updated_at: string | null;
      }>(`
        SELECT id, title, conversation_type, updated_at
        FROM conversations
        ORDER BY updated_at DESC
        LIMIT 100
      `);
      return result.rows.map((row) => ({
        id: row.id,
        title: row.title,
        conversationType: row.conversation_type,
        updatedAt: row.updated_at,
      }));
    },
  };
}
