import type { OrderCreatedEvent } from "@jasakita/contracts";
import type { PaymentRepository } from "./payment.repository";
import { Payment } from "../domain/payment.entity";

export class CreatePaymentFromOrderUseCase {
  constructor(
    private readonly payments: PaymentRepository,
    private readonly provider: string,
  ) {}

  async execute(event: OrderCreatedEvent) {
    const existing = await this.payments.findByOrderId(event.data.orderId);
    if (existing) return { payment: existing, created: false };

    const payment = Payment.create({
      orderId: event.data.orderId,
      customerId: event.data.customerId,
      provider: this.provider,
      amount: event.data.totalPrice,
      currency: event.data.currency,
    });

    const result = await this.payments.createFromOrder({
      payment,
      orderCreatedEventId: event.eventId,
    });

    if (result === "exists") {
      const found = await this.payments.findByOrderId(event.data.orderId);
      if (!found) throw new Error("Payment sudah ada tetapi tidak dapat dibaca");
      return { payment: found, created: false };
    }

    return { payment, created: true };
  }
}
