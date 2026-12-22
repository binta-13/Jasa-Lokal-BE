import type { FastifyInstance } from "fastify";
import type { SearchController } from "./search.controller";

export async function registerSearchRoutes(app: FastifyInstance, controller: SearchController) {
  app.get("/search/services", controller.services);
  app.get("/search/providers", controller.providers);
}
