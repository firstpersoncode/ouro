import { timingSafeEqual } from "node:crypto";

export type ActorRole = "owner" | "worker" | "integration";

export interface Actor {
  id: string;
  role: ActorRole;
  /** Optional human/agent-readable name for audit context. */
  name?: string;
}

export interface AuthConfig {
  ownerToken?: string;
  workerToken?: string;
  integrationToken?: string;
  backendToken?: string;
}

export interface AuthenticatedRequest {
  authorization?: string;
}

export interface Authenticator {
  authenticate(request: AuthenticatedRequest): Actor | null;
}

function parseBearerToken(authorization: string | undefined): string | null {
  if (!authorization) return null;
  const match = /^Bearer\s+(.+)$/i.exec(authorization.trim());
  return match ? match[1] : null;
}

/**
 * Minimal bearer-token authentication for owner, worker and integration
 * clients. Production deployments should inject these tokens from the secret
 * mechanism rather than hard-coding them.
 */
export function createAuthenticator(config: AuthConfig): Authenticator {
  const entries: Array<{ role: ActorRole; token: string | undefined; id: string; name: string }> = [
    { role: "owner", token: config.ownerToken, id: "owner", name: "owner" },
    { role: "owner", token: config.backendToken, id: "dashboard-proxy", name: "dashboard-proxy" },
    { role: "worker", token: config.workerToken, id: "worker", name: "worker" },
    { role: "integration", token: config.integrationToken, id: "integration", name: "integration" },
  ];
  return {
    authenticate(request: AuthenticatedRequest): Actor | null {
      const token = parseBearerToken(request.authorization);
      if (!token) return null;
      for (const entry of entries) {
        if (entry.token && token.length === entry.token.length) {
          try {
            if (timingSafeEqual(Buffer.from(token), Buffer.from(entry.token))) {
              return { id: entry.id, role: entry.role, name: entry.name };
            }
          } catch {
            // Fall through.
          }
        }
      }
      return null;
    },
  };
}
