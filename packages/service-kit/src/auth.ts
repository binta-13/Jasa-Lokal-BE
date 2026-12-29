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

function readCookie(header: string | undefined, name: string): string | undefined {
  if (!header) return undefined;
  for (const part of header.split(";")) {
    const [key, ...rest] = part.trim().split("=");
    if (key === name) return rest.join("=");
  }
  return undefined;
}

/**
 * Fastify preHandler that validates the bearer token before the request reaches
 * the route handler. Authorization decisions still belong to the owning
 * service; this only establishes identity.
 */
export function createAuthGuard(secret: string) {
  return async function authGuard(request: FastifyRequest, reply: FastifyReply) {
    const value = request.headers.authorization;
    const bearer = value?.startsWith("Bearer ") ? value.slice(7) : undefined;
    const token = bearer || readCookie(request.headers.cookie, "jk_access_token");
    const claims = token ? verifyAccessToken(token, secret) : null;
    if (!claims) {
      return reply.code(401).send({
        data: null,
        error: { code: "UNAUTHENTICATED", message: "Token tidak valid" },
        meta: { requestId: request.id },
      });
    }
    (request as AuthenticatedRequest).user = claims;
    // Token dari cookie dinormalisasi ke header, karena service meneruskan header ini saat
    // memanggil service lain (mis. order/catalog -> provider /me).
    request.headers.authorization = `Bearer ${token}`;
  };
}
