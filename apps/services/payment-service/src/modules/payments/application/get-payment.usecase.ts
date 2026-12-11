import type { AuthContext } from "@jasakita/service-kit";
import { PaymentForbiddenError, PaymentNotFoundError } from "../domain/payment.errors";
import type { PaymentRepository } from "./payment.repository";

export class GetPaymentUseCase {
  constructor(private readonly payments: PaymentRepository) {}

  async byId(paymentId: string, context: AuthContext) {
    const payment = await this.payments.findById(paymentId);
    if (!payment) throw new PaymentNotFoundError(paymentId);
    if (context.role !== "ADMIN" && payment.customerId !== context.userId) {
      throw new PaymentForbiddenError();
    }
    return payment.toSnapshot();
  }

  async byOrderId(orderId: string, context: AuthContext) {
    const payment = await this.payments.findByOrderId(orderId);
    if (!payment) throw new PaymentNotFoundError(orderId);
    if (context.role !== "ADMIN" && payment.customerId !== context.userId) {
      throw new PaymentForbiddenError();
    }
    return payment.toSnapshot();
  }
}
