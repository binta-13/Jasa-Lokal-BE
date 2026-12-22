import type { FastifyReply, FastifyRequest } from "fastify";
import { getAuthContext } from "@jasakita/service-kit";
import type { CreateOrderUseCase } from "../application/create-order.usecase";
import type { GetOrderUseCase } from "../application/get-order.usecase";
import type { ListOrdersUseCase } from "../application/list-orders.usecase";
import type { TransitionOrderUseCase } from "../application/transition-order.usecase";
import {
  createOrderRequestSchema,
  listOrdersQuerySchema,
  transitionOrderRequestSchema,
} from "./order.schema";

export class OrderController {
  constructor(
    private readonly createOrder: CreateOrderUseCase,
    private readonly getOrder: GetOrderUseCase,
    private readonly listOrders: ListOrdersUseCase,
    private readonly transitionOrder: TransitionOrderUseCase,
  ) {}

  create = async (request: FastifyRequest, reply: FastifyReply) => {
    const context = getAuthContext(request)!;
    const body = createOrderRequestSchema.parse(request.body);
    const order = await this.createOrder.execute(body, context, request.id);
    return reply.code(201).send({ data: order, error: null, meta: { requestId: request.id } });
  };

  get = async (request: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) => {
    const context = getAuthContext(request)!;
    const order = await this.getOrder.execute(request.params.id, context, request.id);
    return reply.send({ data: order, error: null, meta: { requestId: request.id } });
  };

  list = async (request: FastifyRequest, reply: FastifyReply) => {
    const context = getAuthContext(request)!;
    const query = listOrdersQuerySchema.parse(request.query);
    const result = await this.listOrders.execute(query, context, request.id);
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

  transition = async (request: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) => {
    const context = getAuthContext(request)!;
    const body = transitionOrderRequestSchema.parse(request.body);
    const order = await this.transitionOrder.execute(
      request.params.id,
      body.event,
      context,
      request.id,
    );
    return reply.send({ data: order, error: null, meta: { requestId: request.id } });
  };
}
