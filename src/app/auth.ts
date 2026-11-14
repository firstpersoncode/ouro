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
  const roles: Array<[ActorRole, string | undefined]> = [
    ["owner", config.ownerToken],
    ["owner", config.backendToken],
    ["worker", config.workerToken],
    ["integration", config.integrationToken],
  ];
  return {
    authenticate(request: AuthenticatedRequest): Actor | null {
      const token = parseBearerToken(request.authorization);
      if (!token) return null;
      for (const [role, expected] of roles) {
        if (expected && token.length === expected.length) {
          try {
            if (timingSafeEqual(Buffer.from(token), Buffer.from(expected))) {
              return { id: role, role, name: role };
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
