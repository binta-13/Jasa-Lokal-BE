import type { FastifyReply, FastifyRequest } from "fastify";
import { verifyAccessToken, type Claims } from "./jwt";

export type AuthenticatedRequest = FastifyRequest & { user: Claims };

export type AuthContext = {
  userId: string;
  role: "USER" | "ADMIN";
  authorization: string;
};

export function getAuthContext(request: FastifyRequest): AuthContext | null {
  const user = (request as AuthenticatedRequest).user;
  if (!user) return null;
  return {
    userId: user.sub,
    role: user.role,
    authorization: request.headers.authorization ?? "",
  };
}

export function requireAuth(request: FastifyRequest, reply: FastifyReply): AuthContext | null {
  const context = getAuthContext(request);
  if (!context) {
    reply.code(401).send({
      data: null,
      error: { code: "UNAUTHENTICATED", message: "Token tidak valid" },
      meta: { requestId: request.id },
    });
    return null;
  }
  return context;
}

/**
 * Fastify preHandler that validates the bearer token before the request reaches
 * the route handler. Authorization decisions still belong to the owning
 * service; this only establishes identity.
 */
export function createAuthGuard(secret: string) {
  return async function authGuard(request: FastifyRequest, reply: FastifyReply) {
    const value = request.headers.authorization;
    const token = value?.startsWith("Bearer ") ? value.slice(7) : undefined;
    const claims = token ? verifyAccessToken(token, secret) : null;
    if (!claims) {
      return reply.code(401).send({
        data: null,
        error: { code: "UNAUTHENTICATED", message: "Token tidak valid" },
        meta: { requestId: request.id },
      });
    }
    (request as AuthenticatedRequest).user = claims;
  };
}
