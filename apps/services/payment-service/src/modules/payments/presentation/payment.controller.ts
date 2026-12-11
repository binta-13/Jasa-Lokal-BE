import type { FastifyReply, FastifyRequest } from "fastify";
import { paymentWebhookRequestSchema } from "@jasakita/contracts";
import { getAuthContext } from "@jasakita/service-kit";
import { InvalidWebhookSignatureError } from "../domain/payment.errors";
import { verifyWebhookSignature } from "../../../shared/signature";
import type { GetPaymentUseCase } from "../application/get-payment.usecase";
import type { ProcessWebhookUseCase } from "../application/process-webhook.usecase";

export class PaymentController {
  constructor(
    private readonly getPayment: GetPaymentUseCase,
    private readonly processWebhook: ProcessWebhookUseCase,
    private readonly webhookSecret: string,
  ) {}

  get = async (request: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) => {
    const context = getAuthContext(request)!;
    const payment = await this.getPayment.byId(request.params.id, context);
    return reply.send({ data: payment, error: null, meta: { requestId: request.id } });
  };

  getByOrder = async (
    request: FastifyRequest<{ Params: { orderId: string } }>,
    reply: FastifyReply,
  ) => {
    const context = getAuthContext(request)!;
    const payment = await this.getPayment.byOrderId(request.params.orderId, context);
    return reply.send({ data: payment, error: null, meta: { requestId: request.id } });
  };

  webhook = async (request: FastifyRequest, reply: FastifyReply) => {
    const rawBody = (request as FastifyRequest & { rawBody?: Buffer }).rawBody ?? Buffer.from("");
    const signature = request.headers["x-payment-signature"];
    const signatureValue = Array.isArray(signature) ? signature[0] : signature;

    if (!verifyWebhookSignature(rawBody, signatureValue, this.webhookSecret)) {
      throw new InvalidWebhookSignatureError();
    }

    const body = paymentWebhookRequestSchema.parse(request.body);
    const result = await this.processWebhook.execute(
      body,
      body as unknown as Record<string, unknown>,
    );

    return reply.code(202).send({
      data: {
        paymentId: result.payment.paymentId,
        status: result.payment.status,
        idempotent: result.result === "duplicate",
      },
      error: null,
      meta: { requestId: request.id },
    });
  };
}
