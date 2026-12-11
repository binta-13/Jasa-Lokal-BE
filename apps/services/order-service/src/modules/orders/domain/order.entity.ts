import { randomUUID } from "node:crypto";
import type { OrderSnapshot } from "@jasakita/contracts";
import {
  transitionOrder,
  type OrderActor,
  type OrderEvent,
  type OrderStatus,
} from "./order-status";

export type OrderProps = {
  id: string;
  customerId: string;
  providerId: string;
  serviceId: string;
  scheduledAt: Date;
  address: string;
  notes?: string | null;
  serviceTitleSnapshot: string;
  providerNameSnapshot?: string | null;
  customerNameSnapshot?: string | null;
  totalPrice: number;
  currency: string;
  status: OrderStatus;
  createdAt: Date;
  updatedAt: Date;
};

export type CreateOrderProps = {
  customerId: string;
  providerId: string;
  serviceId: string;
  scheduledAt: Date;
  address: string;
  notes?: string | null;
  serviceTitleSnapshot: string;
  providerNameSnapshot?: string | null;
  customerNameSnapshot?: string | null;
  totalPrice: number;
  currency?: string;
};

export class Order {
  private constructor(private readonly props: OrderProps) {}

  static create(input: CreateOrderProps): Order {
    const now = new Date();
    return new Order({
      id: randomUUID(),
      customerId: input.customerId,
      providerId: input.providerId,
      serviceId: input.serviceId,
      scheduledAt: input.scheduledAt,
      address: input.address,
      notes: input.notes ?? null,
      serviceTitleSnapshot: input.serviceTitleSnapshot,
      providerNameSnapshot: input.providerNameSnapshot ?? null,
      customerNameSnapshot: input.customerNameSnapshot ?? null,
      totalPrice: input.totalPrice,
      currency: input.currency ?? "IDR",
      status: "PENDING_PAYMENT",
      createdAt: now,
      updatedAt: now,
    });
  }

  static fromPersistence(props: OrderProps): Order {
    return new Order({ ...props });
  }

  get id() {
    return this.props.id;
  }
  get customerId() {
    return this.props.customerId;
  }
  get providerId() {
    return this.props.providerId;
  }
  get serviceId() {
    return this.props.serviceId;
  }
  get scheduledAt() {
    return this.props.scheduledAt;
  }
  get address() {
    return this.props.address;
  }
  get notes() {
    return this.props.notes;
  }
  get serviceTitleSnapshot() {
    return this.props.serviceTitleSnapshot;
  }
  get providerNameSnapshot() {
    return this.props.providerNameSnapshot;
  }
  get customerNameSnapshot() {
    return this.props.customerNameSnapshot;
  }
  get totalPrice() {
    return this.props.totalPrice;
  }
  get currency() {
    return this.props.currency;
  }
  get status() {
    return this.props.status;
  }
  get createdAt() {
    return this.props.createdAt;
  }
  get updatedAt() {
    return this.props.updatedAt;
  }

  transition(event: OrderEvent, actor: OrderActor): { from: OrderStatus; to: OrderStatus } {
    const from = this.props.status;
    const to = transitionOrder(from, event, actor);
    this.props.status = to;
    this.props.updatedAt = new Date();
    return { from, to };
  }

  toSnapshot(): OrderSnapshot {
    return {
      orderId: this.props.id,
      customerId: this.props.customerId,
      providerId: this.props.providerId,
      serviceId: this.props.serviceId,
      serviceTitle: this.props.serviceTitleSnapshot,
      totalPrice: this.props.totalPrice,
      currency: this.props.currency,
      status: this.props.status,
      scheduledAt: this.props.scheduledAt.toISOString(),
      address: this.props.address,
      notes: this.props.notes ?? null,
      createdAt: this.props.createdAt.toISOString(),
      updatedAt: this.props.updatedAt.toISOString(),
    };
  }
}
