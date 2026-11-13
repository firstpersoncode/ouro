import { createHash, randomBytes } from "node:crypto";
import type { Actor } from "./auth.js";
import pg from "pg";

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
  return {
    async createSession(actor, ttlMs = DEFAULT_TTL_MS) {
      const token = randomBytes(32).toString("base64url");
      const hash = hashToken(token);
      const expiresAt = new Date(Date.now() + ttlMs);
      await client.query(
        `INSERT INTO dashboard_sessions (id, token_hash, actor_id, actor_role, expires_at)
         VALUES (gen_random_uuid(), $1, $2, $3, $4)`,
        [hash, actor.id, actor.role, expiresAt],
      );
      return token;
    },
    async validateSession(token) {
      if (!token) return null;
      const result = await client.query<{
        actor_id: string;
        actor_role: string;
        expires_at: string;
        revoked_at: string | null;
      }>(
        `SELECT actor_id, actor_role, expires_at, revoked_at
         FROM dashboard_sessions WHERE token_hash = $1`,
        [hashToken(token)],
      );
      const row = result.rows[0];
      if (!row || row.revoked_at) return null;
      if (new Date(row.expires_at).getTime() <= Date.now()) return null;
      return { id: row.actor_id, role: row.actor_role as Actor["role"], name: row.actor_id };
    },
    async revokeSession(token) {
      if (!token) return;
      await client.query(
        `UPDATE dashboard_sessions SET revoked_at = now() WHERE token_hash = $1 AND revoked_at IS NULL`,
        [hashToken(token)],
      );
    },
  };
}