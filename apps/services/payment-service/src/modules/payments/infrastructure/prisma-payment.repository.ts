import { Prisma, PrismaClient } from "../../../generated/client";
import type { PaymentStatus } from "@jasakita/contracts";
import { Payment } from "../domain/payment.entity";
import { PaymentConflictError } from "../domain/payment.errors";
import type {
  OutboxEventInput,
  PaymentRepository,
  ProcessWebhookInput,
} from "../application/payment.repository";

type PaymentRow = Awaited<ReturnType<PrismaClient["payment"]["findUniqueOrThrow"]>>;

function toDomain(row: PaymentRow): Payment {
  return Payment.fromPersistence(
    {
      id: row.id,
      orderId: row.orderId,
      customerId: row.customerId,
      provider: row.provider,
      externalRef: row.externalRef,
      amount: Number(row.amount),
      currency: row.currency,
      status: row.status as PaymentStatus,
      idempotencyKey: row.idempotencyKey,
      paidAt: row.paidAt,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
    },
    row.metadata as Record<string, unknown> | undefined,
  );
}

export class PrismaPaymentRepository implements PaymentRepository {
  constructor(private readonly prisma: PrismaClient) {}

  async createFromOrder(input: {
    payment: Payment;
    orderCreatedEventId: string;
  }): Promise<"created" | "exists"> {
    try {
      return await this.prisma.$transaction(async (tx) => {
        const processed = await tx.processedEvent.findUnique({
          where: { eventId: input.orderCreatedEventId },
        });
        if (processed) return "exists";

        const existing = await tx.payment.findUnique({
          where: { orderId: input.payment.orderId },
        });
        if (existing) {
          await tx.processedEvent.create({
            data: { eventId: input.orderCreatedEventId, eventType: "order.created.v1" },
          });
          return "exists";
        }

        await tx.payment.create({
          data: {
            id: input.payment.id,
            orderId: input.payment.orderId,
            customerId: input.payment.customerId,
            provider: input.payment.provider,
            externalRef: input.payment.externalRef,
            amount: input.payment.amount,
            currency: input.payment.currency,
            status: input.payment.status,
            idempotencyKey: input.payment.idempotencyKey,
            metadata: input.payment.metadata as Prisma.InputJsonValue | undefined,
          },
        });

        await tx.processedEvent.create({
          data: { eventId: input.orderCreatedEventId, eventType: "order.created.v1" },
        });

        return "created";
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
        return "exists";
      }
      throw error;
    }
  }

  async findById(id: string): Promise<Payment | null> {
    const row = await this.prisma.payment.findUnique({ where: { id } });
    return row ? toDomain(row) : null;
  }

  async findByOrderId(orderId: string): Promise<Payment | null> {
    const row = await this.prisma.payment.findUnique({ where: { orderId } });
    return row ? toDomain(row) : null;
  }

  async processWebhook(input: ProcessWebhookInput): Promise<"processed" | "duplicate"> {
    return this.prisma.$transaction(async (tx) => {
      const webhook = await tx.paymentWebhookEvent.findUnique({
        where: { eventId: input.eventId },
      });
      if (webhook) return "duplicate";

      const processed = await tx.processedEvent.findUnique({
        where: { eventId: input.eventId },
      });
      if (processed) return "duplicate";

      const updated = await tx.payment.updateMany({
        where: { id: input.payment.id, status: input.expectedStatus },
        data: {
          status: input.payment.status,
          paidAt: input.payment.paidAt,
          externalRef: input.payment.externalRef,
          updatedAt: new Date(),
        },
      });

      if (updated.count === 0) {
        throw new PaymentConflictError("Payment sudah diproses oleh event lain");
      }

      await tx.paymentWebhookEvent.create({
        data: {
          eventId: input.eventId,
          paymentId: input.payment.id,
          eventType: input.eventType,
          payload: input.payload as Prisma.InputJsonValue,
        },
      });

      await this.writeOutbox(tx, input.payment.id, input.outbox);

      await tx.processedEvent.create({
        data: { eventId: input.eventId, eventType: input.eventType },
      });

      return "processed";
    });
  }

  private async writeOutbox(
    tx: Prisma.TransactionClient,
    aggregateId: string,
    events: OutboxEventInput[],
  ): Promise<void> {
    for (const event of events) {
      await tx.outboxEvent.create({
        data: {
          aggregateType: "Payment",
          aggregateId,
          eventType: event.eventType,
          payload: event.payload as Prisma.InputJsonValue,
        },
      });
    }
  }
}
