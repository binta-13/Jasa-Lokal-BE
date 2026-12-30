import type { FastifyReply, FastifyRequest } from "fastify";
import { isUuid, ValidationError } from "./uuid";

export function uuidParamsGuard(
  ...fields: string[]
): (request: FastifyRequest, reply: FastifyReply) => Promise<void> {
  const keys = fields.length ? fields : ["id"];
  return async (request, reply) => {
    const params = (request.params ?? {}) as Record<string, string>;
    for (const key of keys) {
      const value = params[key];
      if (typeof value === "string" && !isUuid(value)) {
        return reply.code(400).send({
          data: null,
          error: { code: "VALIDATION_ERROR", message: `${key} harus berupa UUID yang valid` },
          meta: { requestId: request.id },
        });
      }
    }
  };
}

export function uuidQueryGuard(
  ...fields: string[]
): (request: FastifyRequest, reply: FastifyReply) => Promise<void> {
  return async (request, reply) => {
    const query = (request.query ?? {}) as Record<string, unknown>;
    for (const key of fields) {
      const value = query[key];
      if (typeof value === "string" && value && !isUuid(value)) {
        return reply.code(400).send({
          data: null,
          error: { code: "VALIDATION_ERROR", message: `${key} harus berupa UUID yang valid` },
          meta: { requestId: request.id },
        });
      }
    }
  };
}
