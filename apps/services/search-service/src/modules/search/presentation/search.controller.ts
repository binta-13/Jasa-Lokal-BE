import type { FastifyReply, FastifyRequest } from "fastify";
import { searchProvidersQuerySchema, searchServicesQuerySchema } from "@jasakita/contracts";
import type { SearchRepository } from "../application/search.repository";

export class SearchController {
  constructor(private readonly search: SearchRepository) {}

  services = async (request: FastifyRequest, reply: FastifyReply) => {
    const query = searchServicesQuerySchema.parse(request.query);
    const result = await this.search.searchServices(query);
    return reply.send({
      data: result.items,
      error: null,
      meta: {
        requestId: request.id,
        count: result.items.length,
        total: result.total,
        page: query.page,
        pageSize: query.pageSize,
      },
    });
  };

  providers = async (request: FastifyRequest, reply: FastifyReply) => {
    const query = searchProvidersQuerySchema.parse(request.query);
    const result = await this.search.searchProviders(query);
    return reply.send({
      data: result.items,
      error: null,
      meta: {
        requestId: request.id,
        count: result.items.length,
        total: result.total,
        page: query.page,
        pageSize: query.pageSize,
      },
    });
  };
}
