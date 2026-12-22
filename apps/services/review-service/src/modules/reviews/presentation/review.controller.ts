import type { FastifyReply, FastifyRequest } from "fastify";
import { getAuthContext } from "@jasakita/service-kit";
import type { CreateReviewUseCase } from "../application/create-review.usecase";
import type { GetReviewUseCase } from "../application/get-review.usecase";
import type { ListProviderReviewsUseCase } from "../application/list-provider-reviews.usecase";
import { createReviewRequestSchema, providerReviewsQuerySchema } from "./review.schema";

export class ReviewController {
  constructor(
    private readonly createReview: CreateReviewUseCase,
    private readonly getReview: GetReviewUseCase,
    private readonly listProviderReviews: ListProviderReviewsUseCase,
  ) {}

  create = async (request: FastifyRequest, reply: FastifyReply) => {
    const context = getAuthContext(request)!;
    const body = createReviewRequestSchema.parse(request.body);
    const review = await this.createReview.execute(body, context);
    return reply.code(201).send({ data: review, error: null, meta: { requestId: request.id } });
  };

  byId = async (request: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) => {
    const review = await this.getReview.byId(request.params.id);
    return reply.send({ data: review, error: null, meta: { requestId: request.id } });
  };

  byOrder = async (
    request: FastifyRequest<{ Params: { orderId: string } }>,
    reply: FastifyReply,
  ) => {
    const context = getAuthContext(request)!;
    const review = await this.getReview.byOrderId(request.params.orderId, context);
    return reply.send({ data: review, error: null, meta: { requestId: request.id } });
  };

  byProvider = async (
    request: FastifyRequest<{ Params: { providerId: string } }>,
    reply: FastifyReply,
  ) => {
    const query = providerReviewsQuerySchema.parse(request.query);
    const result = await this.listProviderReviews.execute(
      request.params.providerId,
      query.page,
      query.pageSize,
    );
    return reply.send({
      data: result.items,
      error: null,
      meta: {
        requestId: request.id,
        count: result.items.length,
        total: result.total,
        page: result.page,
        pageSize: result.pageSize,
      },
    });
  };
}
