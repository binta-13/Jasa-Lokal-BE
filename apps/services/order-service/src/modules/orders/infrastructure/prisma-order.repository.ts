import { randomUUID } from "node:crypto";
import { Prisma, PrismaClient } from "../../../generated/client";
import { Order } from "../domain/order.entity";
import { OrderConflictError } from "../domain/order.errors";
import { transitionOrder, type OrderEvent, type OrderStatus } from "../domain/order-status";
import type {
  AuditInput,
  ListOrdersInput,
  OrderRepository,
  OutboxEventInput,
  PaymentResultInput,
  ReviewResultInput,
} from "../application/order.repository";

type OrderRow = Awaited<ReturnType<PrismaClient["order"]["findUniqueOrThrow"]>>;

function toDomain(row: OrderRow): Order {
  return Order.fromPersistence({
    id: row.id,
    customerId: row.customerId,
    providerId: row.providerId,
    serviceId: row.serviceId,
    scheduledAt: row.scheduledAt,
    address: row.address,
    notes: row.notes,
    serviceTitleSnapshot: row.serviceTitleSnapshot,
    providerNameSnapshot: row.providerNameSnapshot,
    customerNameSnapshot: row.customerNameSnapshot,
    totalPrice: Number(row.totalPrice),
    currency: row.currency,
    status: row.status as OrderStatus,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  });
}

export class PrismaOrderRepository implements OrderRepository {
  constructor(private readonly prisma: PrismaClient) {}

  async create(order: Order, audit: AuditInput, outbox: OutboxEventInput[]): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      await tx.order.create({
        data: {
          id: order.id,
          customerId: order.customerId,
          providerId: order.providerId,
          serviceId: order.serviceId,
          scheduledAt: order.scheduledAt,
          address: order.address,
          notes: order.notes,
          serviceTitleSnapshot: order.serviceTitleSnapshot,
          providerNameSnapshot: order.providerNameSnapshot,
          customerNameSnapshot: order.customerNameSnapshot,
          totalPrice: order.totalPrice,
          currency: order.currency,
          status: order.status,
        },
      });

      await tx.auditLog.create({
        data: {
          orderId: order.id,
          actorId: audit.actorId,
          action: audit.action,
          fromValue: audit.fromValue,
          toValue: audit.toValue,
          metadata: audit.metadata as Prisma.InputJsonValue | undefined,
        },
      });

      await this.writeOutbox(tx, order.id, outbox);
    });
  }

  async findById(id: string): Promise<Order | null> {
    const row = await this.prisma.order.findUnique({ where: { id } });
    return row ? toDomain(row) : null;
  }

  async list(input: ListOrdersInput): Promise<{ items: Order[]; total: number }> {
    const where: Prisma.OrderWhereInput = input.customerId
      ? { customerId: input.customerId }
      : { providerId: input.providerId };
    const [rows, total] = await this.prisma.$transaction([
      this.prisma.order.findMany({
        where,
        orderBy: { createdAt: "desc" },
        skip: (input.page - 1) * input.pageSize,
        take: input.pageSize,
      }),
      this.prisma.order.count({ where }),
    ]);
    return { items: rows.map(toDomain), total };
  }

  async transition(input: {
    order: Order;
    expectedStatus: OrderStatus;
    event: OrderEvent;
    actor: "CUSTOMER" | "PROVIDER" | "SYSTEM" | "ADMIN";
    audit: AuditInput;
    outbox: OutboxEventInput[];
  }): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      const updated = await tx.order.updateMany({
        where: { id: input.order.id, status: input.expectedStatus },
        data: { status: input.order.status, updatedAt: new Date() },
      });

      if (updated.count === 0) {
        throw new OrderConflictError(input.order.id, input.expectedStatus);
      }

      await tx.auditLog.create({
        data: {
          orderId: input.order.id,
          actorId: input.audit.actorId,
          action: input.audit.action,
          fromValue: input.audit.fromValue,
          toValue: input.audit.toValue,
          metadata: input.audit.metadata as Prisma.InputJsonValue | undefined,
        },
      });

      await this.writeOutbox(tx, input.order.id, input.outbox);
    });
  }

  async applyPaymentResult(input: PaymentResultInput): Promise<"processed" | "ignored"> {
    return this.prisma.$transaction(async (tx) => {
      const existing = await tx.processedEvent.findUnique({ where: { eventId: input.eventId } });
      if (existing) return "ignored";

      const row = await tx.order.findUnique({ where: { id: input.orderId } });
      if (!row) {
        await tx.processedEvent.create({
          data: { eventId: input.eventId, eventType: input.eventType },
        });
        return "ignored";
      }

      const event: OrderEvent =
        input.eventType === "payment.succeeded.v1" ? "PAYMENT_SUCCEEDED" : "PAYMENT_FAILED";

      let nextStatus: OrderStatus;
      try {
        nextStatus = transitionOrder(row.status as OrderStatus, event, "SYSTEM");
      } catch {
        await tx.processedEvent.create({
          data: { eventId: input.eventId, eventType: input.eventType },
        });
        return "ignored";
      }

      await tx.order.update({ where: { id: row.id }, data: { status: nextStatus } });
      await tx.auditLog.create({
        data: {
          orderId: row.id,
          actorId: input.actorId,
          action: event,
          fromValue: row.status,
          toValue: nextStatus,
          metadata: { source: input.eventType },
        },
      });

      const now = new Date().toISOString();
      const outbox: OutboxEventInput[] = [
        {
          eventType: "order.status-changed.v1",
          payload: {
            eventId: randomUUID(),
            eventType: "order.status-changed.v1",
            version: 1,
            producer: "order-service",
            occurredAt: now,
            data: {
              orderId: row.id,
              from: row.status,
              to: nextStatus,
              event,
              actorId: input.actorId,
              changedAt: now,
            },
          },
        },
      ];

      if (event === "PAYMENT_FAILED") {
        outbox.push({
          eventType: "order.cancelled.v1",
          payload: {
            eventId: randomUUID(),
            eventType: "order.cancelled.v1",
            version: 1,
            producer: "order-service",
            occurredAt: now,
            data: {
              orderId: row.id,
              cancelledBy: "SYSTEM",
              reason: "Pembayaran gagal",
              cancelledAt: now,
            },
          },
        });
      }

      await this.writeOutbox(tx, row.id, outbox);
      await tx.processedEvent.create({
        data: { eventId: input.eventId, eventType: input.eventType },
      });

      return "processed";
    });
  }

  async applyReviewResult(input: ReviewResultInput): Promise<"processed" | "ignored"> {
    return this.prisma.$transaction(async (tx) => {
      const existing = await tx.processedEvent.findUnique({ where: { eventId: input.eventId } });
      if (existing) return "ignored";

      const row = await tx.order.findUnique({ where: { id: input.orderId } });
      if (!row) {
        await tx.processedEvent.create({
          data: { eventId: input.eventId, eventType: input.eventType },
        });
        return "ignored";
      }

      let nextStatus: OrderStatus;
      try {
        nextStatus = transitionOrder(row.status as OrderStatus, "REVIEW", "CUSTOMER");
      } catch {
        await tx.processedEvent.create({
          data: { eventId: input.eventId, eventType: input.eventType },
        });
        return "ignored";
      }

      await tx.order.update({ where: { id: row.id }, data: { status: nextStatus } });
      await tx.auditLog.create({
        data: {
          orderId: row.id,
          actorId: input.customerId,
          action: "REVIEW",
          fromValue: row.status,
          toValue: nextStatus,
          metadata: { source: input.eventType },
        },
      });

      const now = new Date().toISOString();
      await this.writeOutbox(tx, row.id, [
        {
          eventType: "order.status-changed.v1",
          payload: {
            eventId: randomUUID(),
            eventType: "order.status-changed.v1",
            version: 1,
            producer: "order-service",
            occurredAt: now,
            data: {
              orderId: row.id,
              from: row.status,
              to: nextStatus,
              event: "REVIEW",
              actorId: input.customerId,
              changedAt: now,
            },
          },
        },
      ]);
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
          aggregateType: "Order",
          aggregateId,
          eventType: event.eventType,
          payload: event.payload as Prisma.InputJsonValue,
        },
      });
    }
  }
}
