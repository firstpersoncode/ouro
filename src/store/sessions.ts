import { createHash, randomBytes } from "node:crypto";
import type { Actor } from "../app/auth.js";
import pg from "pg";
import { drizzle } from "drizzle-orm/node-postgres";
import { dashboardSessions } from "./schema.js";
import { eq, and, isNull } from "drizzle-orm";

export interface SessionStore {
  createSession(actor: Actor, ttlMs?: number): Promise<string>;
  validateSession(token: string): Promise<Actor | null>;
  revokeSession(token: string): Promise<void>;
}

const DEFAULT_TTL_MS = 8 * 60 * 60 * 1000;

function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export function createMemorySessionStore(): SessionStore {
  const sessions = new Map<string, { actor: Actor; expiresAt: number; revoked: boolean }>();
  return {
    async createSession(actor, ttlMs = DEFAULT_TTL_MS) {
      const token = randomBytes(32).toString("base64url");
      sessions.set(hashToken(token), { actor, expiresAt: Date.now() + ttlMs, revoked: false });
      return token;
    },
    async validateSession(token) {
      const record = sessions.get(hashToken(token));
      if (!record || record.revoked || record.expiresAt <= Date.now()) return null;
      return record.actor;
    },
    async revokeSession(token) {
      const record = sessions.get(hashToken(token));
      if (record) record.revoked = true;
    },
  };
}

export function createPgSessionStore(client: pg.ClientBase): SessionStore {
  const db: any = drizzle(client as unknown as pg.Client);
  return {
    async createSession(actor, ttlMs = DEFAULT_TTL_MS) {
      const token = randomBytes(32).toString("base64url");
      const hash = hashToken(token);
      const expiresAt = new Date(Date.now() + ttlMs);
      await db.insert(dashboardSessions).values({
        tokenHash: hash,
        actorId: actor.id,
        actorRole: actor.role,
        expiresAt,
      });
      return token;
    },
    async validateSession(token) {
      if (!token) return null;
      const rows = await db
        .select({ actorId: dashboardSessions.actorId, actorRole: dashboardSessions.actorRole, expiresAt: dashboardSessions.expiresAt, revokedAt: dashboardSessions.revokedAt })
        .from(dashboardSessions)
        .where(eq(dashboardSessions.tokenHash, hashToken(token)));
      const row = rows[0];
      if (!row || row.revokedAt) return null;
      if (new Date(row.expiresAt).getTime() <= Date.now()) return null;
      return { id: row.actorId, role: row.actorRole as Actor["role"], name: row.actorId };
    },
    async revokeSession(token) {
      if (!token) return;
      await db
        .update(dashboardSessions)
        .set({ revokedAt: new Date() })
        .where(and(eq(dashboardSessions.tokenHash, hashToken(token)), isNull(dashboardSessions.revokedAt)));
      // Only revoke if not already revoked: emulate conditional by no-op; original had revoked_at IS NULL.
    },
  };
}
